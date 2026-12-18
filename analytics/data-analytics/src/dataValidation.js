/**
 * dataValidation.js
 *
 * Stage 1 — Data Validation, Time-Series Preparation & Data Quality Reporting
 *
 * Validates:
 *   1. Timestamps ("DD-MM-YYYY HH:mm")
 *   2. Station names / Record IDs (_id, SlNo) and duplicate IDs
 *   3. Coordinates (Latitude, Longitude bounds and per-station consistency)
 *   4. Missing values & metadata "-" placeholders
 *   5. Duplicate (Station, Timestamp) records
 *   6. Outliers & potential telemetry fault codes (flagged without deletion)
 *
 * IMPORTANT:
 * - Preserves original measurement values and column names.
 * - Does NOT convert values to mbgl or fabricate missing readings.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MEASUREMENT_COLUMN_NAME } from "./dataLoader.js";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PROCESSED_DIR = path.resolve(
  CURRENT_DIR,
  "../data/processed"
);

export const DEFAULT_VALIDATION_CONFIG = {
  // Geographic bounding box for Nagpur district (with safe buffer)
  nagpurBounds: {
    minLat: 20.4,
    maxLat: 21.9,
    minLng: 78.2,
    maxLng: 79.9,
  },
  flagExactZero: true,
  flagSentinelOne: true,
  flagPositiveValues: true,
  minPlausibleMeter: -100,
  maxPlausibleMeter: 50,
  outlierZScoreThreshold: 3.5,
  includeSuspectInAnalytics: false,
};

/**
 * Parses "DD-MM-YYYY HH:MM" (or ISO "YYYY-MM-DD HH:MM") strictly into UTC timestamp + date key.
 * @param {string} rawTime
 * @returns {{ ms: number, iso: string, dateKey: string, hour: number, minute: number, isSixHourlySlot: boolean } | null}
 */
export function parseAcquisitionTimestamp(rawTime) {
  if (!rawTime) return null;
  const str = String(rawTime).trim();

  let year;
  let month;
  let day;
  let hour;
  let minute;
  let second = 0;

  const dmy = /^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(str);
  if (dmy) {
    day = Number(dmy[1]);
    month = Number(dmy[2]);
    year = Number(dmy[3]);
    hour = Number(dmy[4]);
    minute = Number(dmy[5]);
    second = Number(dmy[6] || 0);
  } else {
    const ymd = /^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(str);
    if (!ymd) return null;
    year = Number(ymd[1]);
    month = Number(ymd[2]);
    day = Number(ymd[3]);
    hour = Number(ymd[4]);
    minute = Number(ymd[5]);
    second = Number(ymd[6] || 0);
  }

  const ms = Date.UTC(year, month - 1, day, hour, minute, second);
  const dt = new Date(ms);

  if (
    Number.isNaN(ms) ||
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  ) {
    return null;
  }

  const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const isSixHourlySlot = minute === 0 && hour % 6 === 0;

  return {
    ms,
    iso: dt.toISOString(),
    dateKey,
    hour,
    minute,
    isSixHourlySlot,
  };
}

function computeMeanStd(values) {
  if (values.length === 0) return { mean: 0, stdDev: 0 };
  const avg = values.reduce((acc, v) => acc + v, 0) / values.length;
  if (values.length < 2) return { mean: avg, stdDev: 0 };
  const variance =
    values.reduce((acc, v) => acc + (v - avg) ** 2, 0) / values.length;
  return { mean: avg, stdDev: Math.sqrt(variance) };
}

function isMissingOrPlaceholder(val) {
  if (val === null || val === undefined) return true;
  const s = String(val).trim().toLowerCase();
  return s === "" || s === "null" || s === "na" || s === "nan";
}

function isCoordinateValid(lat, lng, bounds) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { validGlobal: false, withinNagpurBounds: false };
  }
  const validGlobal = lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  const withinNagpurBounds =
    lat >= bounds.minLat &&
    lat <= bounds.maxLat &&
    lng >= bounds.minLng &&
    lng <= bounds.maxLng;
  return { validGlobal, withinNagpurBounds };
}

/**
 * Validates and tags all telemetry readings for a single station without altering raw values.
 *
 * @param {object} stationRecord - Station object produced by dataLoader.js
 * @param {object} [userConfig]
 * @param {Set<string>} [seenGlobalRecordIds] - Optional shared Set across all stations to catch cross-station duplicate _ids
 * @returns {object}
 */
export function validateStationData(
  stationRecord,
  userConfig = {},
  seenGlobalRecordIds = null
) {
  const config = {
    ...DEFAULT_VALIDATION_CONFIG,
    ...userConfig,
    nagpurBounds: {
      ...DEFAULT_VALIDATION_CONFIG.nagpurBounds,
      ...(userConfig.nagpurBounds || {}),
    },
  };

  const rawReadings = Array.isArray(stationRecord?.readings)
    ? stationRecord.readings
    : [];

  const seenTimestamps = new Set();
  const seenLocalRecordIds = new Set();
  const coordinatePairs = new Set();

  const flagCounts = {
    MISSING_STATION_NAME: 0,
    MISSING_RECORD_ID: 0,
    DUPLICATE_RECORD_ID: 0,
    INVALID_COORDINATES: 0,
    OUTSIDE_NAGPUR_BOUNDS: 0,
    NON_NUMERIC_VALUE: 0,
    INVALID_TIMESTAMP: 0,
    DUPLICATE_TIMESTAMP: 0,
    EXACT_ZERO: 0,
    SENTINEL_ONE: 0,
    POSITIVE_TELEMETRY: 0,
    OUT_OF_PLAUSIBLE_RANGE: 0,
    STATISTICAL_OUTLIER: 0,
    OFF_SCHEDULE_TIME: 0,
  };

  const outlierSamples = [];

  // Pass 1: Validate IDs, coordinates, timestamps, missing values, duplicates, and range
  const tagged = rawReadings.map((row) => {
    const flags = [];

    if (isMissingOrPlaceholder(row.station)) {
      flags.push("MISSING_STATION_NAME");
      flagCounts.MISSING_STATION_NAME += 1;
    }

    if (isMissingOrPlaceholder(row._id)) {
      flags.push("MISSING_RECORD_ID");
      flagCounts.MISSING_RECORD_ID += 1;
    } else {
      const idStr = String(row._id).trim();
      const isDup = seenGlobalRecordIds
        ? seenGlobalRecordIds.has(idStr)
        : seenLocalRecordIds.has(idStr);
      if (isDup) {
        flags.push("DUPLICATE_RECORD_ID");
        flagCounts.DUPLICATE_RECORD_ID += 1;
      } else {
        seenLocalRecordIds.add(idStr);
        if (seenGlobalRecordIds) seenGlobalRecordIds.add(idStr);
      }
    }

    const coordCheck = isCoordinateValid(
      row.latitude,
      row.longitude,
      config.nagpurBounds
    );
    if (!coordCheck.validGlobal) {
      flags.push("INVALID_COORDINATES");
      flagCounts.INVALID_COORDINATES += 1;
    } else {
      coordinatePairs.add(`${row.latitude},${row.longitude}`);
      if (!coordCheck.withinNagpurBounds) {
        flags.push("OUTSIDE_NAGPUR_BOUNDS");
        flagCounts.OUTSIDE_NAGPUR_BOUNDS += 1;
      }
    }

    const parsedTime = parseAcquisitionTimestamp(row.rawTimestamp);
    if (!parsedTime) {
      flags.push("INVALID_TIMESTAMP");
      flagCounts.INVALID_TIMESTAMP += 1;
    } else {
      if (seenTimestamps.has(parsedTime.ms)) {
        flags.push("DUPLICATE_TIMESTAMP");
        flagCounts.DUPLICATE_TIMESTAMP += 1;
      } else {
        seenTimestamps.add(parsedTime.ms);
      }
      if (!parsedTime.isSixHourlySlot) {
        flags.push("OFF_SCHEDULE_TIME");
        flagCounts.OFF_SCHEDULE_TIME += 1;
      }
    }

    const val = row.rawTelemetryMeter;
    if (val === null || !Number.isFinite(val)) {
      flags.push("NON_NUMERIC_VALUE");
      flagCounts.NON_NUMERIC_VALUE += 1;
    } else {
      if (config.flagExactZero && val === 0) {
        flags.push("EXACT_ZERO");
        flagCounts.EXACT_ZERO += 1;
      }
      if (config.flagSentinelOne && (val === 1 || val === -1)) {
        flags.push("SENTINEL_ONE");
        flagCounts.SENTINEL_ONE += 1;
      }
      if (config.flagPositiveValues && val > 0 && val !== 1) {
        flags.push("POSITIVE_TELEMETRY");
        flagCounts.POSITIVE_TELEMETRY += 1;
      }
      if (val < config.minPlausibleMeter || val > config.maxPlausibleMeter) {
        flags.push("OUT_OF_PLAUSIBLE_RANGE");
        flagCounts.OUT_OF_PLAUSIBLE_RANGE += 1;
        if (outlierSamples.length < 5) {
          outlierSamples.push({
            _id: row._id,
            timestamp: row.rawTimestamp,
            value: val,
            reason: "OUT_OF_PLAUSIBLE_RANGE",
          });
        }
      }
    }

    return {
      ...row,
      timestampMs: parsedTime ? parsedTime.ms : null,
      isoTime: parsedTime ? parsedTime.iso : null,
      dateKey: parsedTime ? parsedTime.dateKey : null,
      isSixHourlySlot: parsedTime ? parsedTime.isSixHourlySlot : false,
      flags,
    };
  });

  // Pass 2: Statistical outlier tagging (non-destructive)
  const baselinePool = tagged
    .filter(
      (r) =>
        r.rawTelemetryMeter !== null &&
        !r.flags.includes("INVALID_TIMESTAMP") &&
        !r.flags.includes("EXACT_ZERO") &&
        !r.flags.includes("SENTINEL_ONE") &&
        !r.flags.includes("POSITIVE_TELEMETRY") &&
        !r.flags.includes("OUT_OF_PLAUSIBLE_RANGE")
    )
    .map((r) => r.rawTelemetryMeter);

  const { mean: baseMean, stdDev: baseStd } = computeMeanStd(baselinePool);

  let validCount = 0;
  let suspectCount = 0;
  let invalidCount = 0;

  for (const r of tagged) {
    const hasInvalidFlag =
      r.flags.includes("NON_NUMERIC_VALUE") ||
      r.flags.includes("INVALID_TIMESTAMP") ||
      r.flags.includes("MISSING_STATION_NAME");

    if (!hasInvalidFlag && baseStd > 0 && r.rawTelemetryMeter !== null) {
      const zScore = Math.abs((r.rawTelemetryMeter - baseMean) / baseStd);
      if (
        zScore >= config.outlierZScoreThreshold &&
        !r.flags.includes("OUT_OF_PLAUSIBLE_RANGE")
      ) {
        r.flags.push("STATISTICAL_OUTLIER");
        flagCounts.STATISTICAL_OUTLIER += 1;
        if (outlierSamples.length < 5) {
          outlierSamples.push({
            _id: r._id,
            timestamp: r.rawTimestamp,
            value: r.rawTelemetryMeter,
            zScore: Number(zScore.toFixed(2)),
            reason: "STATISTICAL_OUTLIER",
          });
        }
      }
    }

    const hasSuspectFlag = r.flags.some((f) =>
      [
        "DUPLICATE_RECORD_ID",
        "DUPLICATE_TIMESTAMP",
        "INVALID_COORDINATES",
        "OUTSIDE_NAGPUR_BOUNDS",
        "EXACT_ZERO",
        "SENTINEL_ONE",
        "POSITIVE_TELEMETRY",
        "OUT_OF_PLAUSIBLE_RANGE",
        "STATISTICAL_OUTLIER",
      ].includes(f)
    );

    if (hasInvalidFlag) {
      r.qualityStatus = "INVALID";
      invalidCount += 1;
    } else if (hasSuspectFlag) {
      r.qualityStatus = "SUSPECT";
      suspectCount += 1;
    } else {
      r.qualityStatus = "VALID";
      validCount += 1;
    }

    r.usableForAnalytics =
      r.qualityStatus === "VALID" ||
      (config.includeSuspectInAnalytics && r.qualityStatus === "SUSPECT");
  }

  // Sort chronologically (invalid timestamps placed at end)
  tagged.sort((a, b) => {
    if (a.timestampMs === null && b.timestampMs === null) return 0;
    if (a.timestampMs === null) return 1;
    if (b.timestampMs === null) return -1;
    return a.timestampMs - b.timestampMs;
  });

  const validTimestamps = tagged.filter((r) => r.timestampMs !== null);
  const startDate =
    validTimestamps.length > 0 ? validTimestamps[0].dateKey : null;
  const endDate =
    validTimestamps.length > 0
      ? validTimestamps[validTimestamps.length - 1].dateKey
      : null;

  const tehsilClean =
    stationRecord.tehsil && stationRecord.tehsil !== "-"
      ? stationRecord.tehsil
      : "Unspecified";

  return {
    station: stationRecord.station,
    agency: stationRecord.agency,
    state: stationRecord.state,
    stateLgdCode: stationRecord.stateLgdCode,
    district: stationRecord.district,
    districtLgdCode: stationRecord.districtLgdCode,
    tehsilRaw: stationRecord.tehsil,
    tehsilNormalized: tehsilClean,
    river: stationRecord.river,
    basin: stationRecord.basin,
    latitude: stationRecord.latitude,
    longitude: stationRecord.longitude,
    rlMsl: stationRecord.rlMsl,
    validatedReadings: tagged,
    dataQuality: {
      totalRows: tagged.length,
      validCount,
      suspectCount,
      invalidCount,
      usableCount: tagged.filter((r) => r.usableForAnalytics).length,
      validRatio:
        tagged.length > 0 ? Number((validCount / tagged.length).toFixed(4)) : 0,
      startDate,
      endDate,
      uniqueCoordinatePairs: coordinatePairs.size,
      coordinatesConsistent:
        coordinatePairs.size === 1 && flagCounts.INVALID_COORDINATES === 0,
      tehsilMissingPlaceholder: stationRecord.tehsil === "-",
      flagCounts,
      outlierSamples,
      transformationsApplied: [
        `Preserved original '${MEASUREMENT_COLUMN_NAME}' values unchanged (no mbgl conversion).`,
        "Validated station names, _id uniqueness, coordinates, DD-MM-YYYY HH:mm timestamps, and duplicate (Station, Timestamp) pairs.",
        "Flagged NaN/non-numeric, exact 0, +/-1 sentinels, positive readings, out-of-range spikes, and statistical z-score outliers without deleting any row.",
        config.includeSuspectInAnalytics
          ? "Suspect readings included in usable series per configuration."
          : "Excluded INVALID and SUSPECT rows from clean daily series while preserving all raw records.",
      ],
    },
  };
}

/**
 * Aggregates usable 6-hourly readings into chronological daily summaries
 * without fabricating missing days.
 *
 * @param {Array<object>} validatedReadings
 * @returns {Array<object>}
 */
export function aggregateToDailySeries(validatedReadings) {
  const byDate = new Map();

  for (const r of validatedReadings) {
    if (!r.usableForAnalytics || !r.dateKey || r.rawTelemetryMeter === null) {
      continue;
    }
    if (!byDate.has(r.dateKey)) {
      byDate.set(r.dateKey, []);
    }
    byDate.get(r.dateKey).push(r.rawTelemetryMeter);
  }

  const daily = [];
  for (const [dateKey, values] of byDate.entries()) {
    const sum = values.reduce((a, b) => a + b, 0);
    daily.push({
      date: dateKey,
      timestampMs: Date.parse(`${dateKey}T00:00:00.000Z`),
      avgMeter: Number((sum / values.length).toFixed(4)),
      minMeter: Number(Math.min(...values).toFixed(4)),
      maxMeter: Number(Math.max(...values).toFixed(4)),
      readingCount: values.length,
    });
  }

  daily.sort((a, b) => a.timestampMs - b.timestampMs);
  return daily;
}

/**
 * Stage 1 helper: prepares historical time-series structures (both 6-hourly preserved
 * records and daily summaries) for every station without converting units or fabricating points.
 *
 * @param {object} validatedStation
 * @returns {object}
 */
export function prepareStationHistoricalTimeSeries(validatedStation) {
  const dailySeries = aggregateToDailySeries(validatedStation.validatedReadings);

  const sixHourlySampleCount = validatedStation.validatedReadings.length;
  const usableVals = validatedStation.validatedReadings
    .filter((r) => r.usableForAnalytics && r.rawTelemetryMeter !== null)
    .map((r) => r.rawTelemetryMeter);

  const rawNumericVals = validatedStation.validatedReadings
    .filter((r) => r.rawTelemetryMeter !== null)
    .map((r) => r.rawTelemetryMeter);

  return {
    station: validatedStation.station,
    sourceMetadata: {
      agency: validatedStation.agency,
      state: validatedStation.state,
      stateLgdCode: validatedStation.stateLgdCode,
      district: validatedStation.district,
      districtLgdCode: validatedStation.districtLgdCode,
      tehsil: validatedStation.tehsilRaw,
      river: validatedStation.river,
      basin: validatedStation.basin,
      latitude: validatedStation.latitude,
      longitude: validatedStation.longitude,
      rlMsl: validatedStation.rlMsl,
    },
    measurementColumn: MEASUREMENT_COLUMN_NAME,
    measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
    sixHourlyRecordCount: sixHourlySampleCount,
    dailyObservationCount: dailySeries.length,
    dateRange: {
      startDate: validatedStation.dataQuality.startDate,
      endDate: validatedStation.dataQuality.endDate,
    },
    rawNumericRange:
      rawNumericVals.length > 0
        ? {
            min: Math.min(...rawNumericVals),
            max: Math.max(...rawNumericVals),
          }
        : null,
    usableNumericRange:
      usableVals.length > 0
        ? {
            min: Math.min(...usableVals),
            max: Math.max(...usableVals),
          }
        : null,
    dailySeries,
  };
}

/**
 * Validates all stations in a loaded dataset (Stage 1 core).
 * @param {object} loadedDataset - Output of loadGroundwaterDataset()
 * @param {object} [validationConfig]
 * @returns {object}
 */
export function validateDataset(loadedDataset, validationConfig = {}) {
  const seenGlobalIds = new Set();
  const validatedStations = (loadedDataset?.stations || []).map((st) =>
    validateStationData(st, validationConfig, seenGlobalIds)
  );

  const summary = {
    totalRows: 0,
    validCount: 0,
    suspectCount: 0,
    invalidCount: 0,
    malformedCsvRows: loadedDataset?.malformedRows || 0,
    coordinateValidStations: 0,
    coordinateIssueStations: 0,
    stationsWithOutliers: 0,
    flagTotals: {
      MISSING_STATION_NAME: 0,
      MISSING_RECORD_ID: 0,
      DUPLICATE_RECORD_ID: 0,
      INVALID_COORDINATES: 0,
      OUTSIDE_NAGPUR_BOUNDS: 0,
      NON_NUMERIC_VALUE: 0,
      INVALID_TIMESTAMP: 0,
      DUPLICATE_TIMESTAMP: 0,
      EXACT_ZERO: 0,
      SENTINEL_ONE: 0,
      POSITIVE_TELEMETRY: 0,
      OUT_OF_PLAUSIBLE_RANGE: 0,
      STATISTICAL_OUTLIER: 0,
      OFF_SCHEDULE_TIME: 0,
    },
  };

  for (const st of validatedStations) {
    const dq = st.dataQuality;
    summary.totalRows += dq.totalRows;
    summary.validCount += dq.validCount;
    summary.suspectCount += dq.suspectCount;
    summary.invalidCount += dq.invalidCount;
    if (dq.coordinatesConsistent) summary.coordinateValidStations += 1;
    else summary.coordinateIssueStations += 1;

    if (
      dq.flagCounts.OUT_OF_PLAUSIBLE_RANGE > 0 ||
      dq.flagCounts.STATISTICAL_OUTLIER > 0
    ) {
      summary.stationsWithOutliers += 1;
    }

    for (const key of Object.keys(summary.flagTotals)) {
      summary.flagTotals[key] += dq.flagCounts[key] || 0;
    }
  }

  return {
    sourceFile: loadedDataset.sourceFile,
    sourceFileSizeBytes: loadedDataset.sourceFileSizeBytes,
    loadedAt: loadedDataset.loadedAt,
    measurementColumn: loadedDataset.measurementColumn,
    measurementConvention: loadedDataset.measurementConvention,
    stationCount: validatedStations.length,
    summary,
    stations: validatedStations,
  };
}

/**
 * Generates a complete Stage 1 Data Quality Report across all 91 stations.
 * @param {object} validatedDataset - Output of validateDataset()
 * @returns {object}
 */
export function buildDataQualityReport(validatedDataset) {
  const allStartDates = validatedDataset.stations
    .map((s) => s.dataQuality.startDate)
    .filter(Boolean)
    .sort();
  const allEndDates = validatedDataset.stations
    .map((s) => s.dataQuality.endDate)
    .filter(Boolean)
    .sort();

  const stationsReport = validatedDataset.stations.map((st) => ({
    station: st.station,
    agency: st.agency,
    district: st.district,
    tehsilRaw: st.tehsilRaw,
    tehsilNormalized: st.tehsilNormalized,
    latitude: st.latitude,
    longitude: st.longitude,
    rlMsl: st.rlMsl,
    ...st.dataQuality,
  }));

  return {
    reportGeneratedAt: new Date().toISOString(),
    sourceFile: validatedDataset.sourceFile,
    sourceFileSizeBytes: validatedDataset.sourceFileSizeBytes,
    measurementColumn: validatedDataset.measurementColumn,
    measurementConvention: validatedDataset.measurementConvention,
    measurementLimitation:
      "The CSV metadata does not explicitly specify whether negative values represent depth below ground level (mbgl). Original values and units are preserved without conversion.",
    stationCount: validatedDataset.stationCount,
    overallDateRange: {
      earliestDate: allStartDates[0] || null,
      latestDate: allEndDates[allEndDates.length - 1] || null,
    },
    summary: validatedDataset.summary,
    stations: stationsReport,
  };
}

/**
 * Saves Stage 1 processed outputs into separate JSON files (never touching the original CSV).
 *
 * Files written:
 *   - data-quality-report.json        (District & 91-station validation report)
 *   - stations-grouped-metadata.json  (Station-wise metadata & raw/usable counts)
 *   - historical-daily-timeseries.json (Prepared daily series per station, no synthetic points)
 *
 * @param {object} validatedDataset
 * @param {string} [outputDir=DEFAULT_PROCESSED_DIR]
 * @returns {object} Paths and sizes of written output files
 */
export function saveStage1ProcessedOutputs(
  validatedDataset,
  outputDir = DEFAULT_PROCESSED_DIR
) {
  fs.mkdirSync(outputDir, { recursive: true });

  const qualityReport = buildDataQualityReport(validatedDataset);
  const stationTimeSeries = validatedDataset.stations.map((st) =>
    prepareStationHistoricalTimeSeries(st)
  );
  const groupedMetadata = stationTimeSeries.map((ts) => ({
    station: ts.station,
    sourceMetadata: ts.sourceMetadata,
    measurementColumn: ts.measurementColumn,
    measurementConvention: ts.measurementConvention,
    sixHourlyRecordCount: ts.sixHourlyRecordCount,
    dailyObservationCount: ts.dailyObservationCount,
    dateRange: ts.dateRange,
    rawNumericRange: ts.rawNumericRange,
    usableNumericRange: ts.usableNumericRange,
  }));

  const qualityPath = path.join(outputDir, "data-quality-report.json");
  const metadataPath = path.join(outputDir, "stations-grouped-metadata.json");
  const timeSeriesPath = path.join(
    outputDir,
    "historical-daily-timeseries.json"
  );

  fs.writeFileSync(qualityPath, JSON.stringify(qualityReport, null, 2), "utf8");
  fs.writeFileSync(
    metadataPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        sourceFile: validatedDataset.sourceFile,
        stationCount: groupedMetadata.length,
        stations: groupedMetadata,
      },
      null,
      2
    ),
    "utf8"
  );
  fs.writeFileSync(
    timeSeriesPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        sourceFile: validatedDataset.sourceFile,
        measurementColumn: validatedDataset.measurementColumn,
        measurementConvention: validatedDataset.measurementConvention,
        stationCount: stationTimeSeries.length,
        stations: stationTimeSeries,
      },
      null,
      2
    ),
    "utf8"
  );

  return {
    outputDir,
    files: {
      dataQualityReport: qualityPath,
      stationsGroupedMetadata: metadataPath,
      historicalDailyTimeSeries: timeSeriesPath,
    },
    qualityReport,
    stationCount: stationTimeSeries.length,
  };
}

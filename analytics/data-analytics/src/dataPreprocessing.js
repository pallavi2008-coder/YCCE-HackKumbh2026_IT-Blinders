/**
 * dataPreprocessing.js
 *
 * Professional Data Preprocessing Stage for JALRAKSHAK (Nagpur Groundwater Dataset).
 *
 * Responsibilities:
 *  1. Reuse dataLoader.js & dataValidation.js to load and validate all 299,164 records.
 *  2. Standardize timestamps into strict ISO 8601 format (preserving raw timestamps).
 *  3. Generate standardized, unique station IDs while keeping original station names.
 *  4. Handle missing values and detect duplicate records without fabricating points.
 *  5. Detect unusual measurements using statistical IQR (Interquartile Range) fences
 *     alongside telemetry quality flags — WITHOUT deleting outliers.
 *  6. Preserve original measurement values & units (no unconfirmed mbgl conversion).
 *  7. Write a separate cleaned dataset and a JSON data quality report.
 */

import fs from "node:fs";
import path from "node:path";
import {
  MEASUREMENT_COLUMN_NAME,
  loadGroundwaterDataset,
} from "./dataLoader.js";
import {
  DEFAULT_PROCESSED_DIR,
  aggregateToDailySeries,
  validateDataset,
} from "./dataValidation.js";

export const DEFAULT_PREPROCESSING_CONFIG = {
  stationIdPrefix: "NGP",
  iqrMultiplier: 1.5, // Standard Tukey fence: [Q1 - 1.5*IQR, Q3 + 1.5*IQR]
  minPointsForIqr: 4,
  excludeOutliersInCleanSeries: true, // Excludes flagged outliers from clean daily summary while keeping raw rows
};

/**
 * Computes a linear-interpolated quantile (0 <= p <= 1) on a sorted ascending array.
 * @param {number[]} sortedValues
 * @param {number} p
 * @returns {number}
 */
function quantile(sortedValues, p) {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return sortedValues[0];
  const index = (sortedValues.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sortedValues[lower];
  const weight = index - lower;
  return sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight;
}

/**
 * Computes Interquartile Range (IQR) statistics and Tukey fences on numeric readings.
 *
 * @param {number[]} values
 * @param {number} [iqrMultiplier=1.5]
 * @returns {object}
 */
export function computeIqrStats(values, iqrMultiplier = 1.5) {
  const numeric = (values || [])
    .filter((v) => v !== null && Number.isFinite(v))
    .slice()
    .sort((a, b) => a - b);

  if (numeric.length < 4) {
    return {
      sampleSize: numeric.length,
      available: false,
      q1: null,
      median: numeric.length > 0 ? quantile(numeric, 0.5) : null,
      q3: null,
      iqr: null,
      lowerFence: null,
      upperFence: null,
    };
  }

  const q1 = quantile(numeric, 0.25);
  const median = quantile(numeric, 0.5);
  const q3 = quantile(numeric, 0.75);
  const iqr = q3 - q1;

  return {
    sampleSize: numeric.length,
    available: true,
    q1: Number(q1.toFixed(4)),
    median: Number(median.toFixed(4)),
    q3: Number(q3.toFixed(4)),
    iqr: Number(iqr.toFixed(4)),
    lowerFence: Number((q1 - iqrMultiplier * iqr).toFixed(4)),
    upperFence: Number((q3 + iqrMultiplier * iqr).toFixed(4)),
  };
}

/**
 * Generates a standardized, URL-safe station identifier without losing the original name.
 * Example: "Ajangaon Bk" -> "NGP-AJANGAON-BK"
 *
 * @param {string} originalName
 * @param {Set<string>} [usedIds]
 * @param {string} [prefix="NGP"]
 * @returns {string}
 */
export function standardizeStationId(originalName, usedIds = null, prefix = "NGP") {
  const baseSlug = String(originalName || "UNKNOWN")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  const baseId = `${prefix}-${baseSlug || "STATION"}`;
  if (!usedIds) return baseId;

  let candidate = baseId;
  let suffix = 2;
  while (usedIds.has(candidate)) {
    candidate = `${baseId}-${suffix}`;
    suffix += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

/**
 * Preprocesses a single validated station:
 *  - Assigns standardized stationId
 *  - Standardizes timestamps to ISO 8601
 *  - Applies IQR outlier detection alongside validation flags (never deletes outliers)
 *  - Preserves original telemetry values & units
 *
 * @param {object} validatedStation - Output station from validateDataset()
 * @param {Set<string>} usedIds
 * @param {object} [userConfig]
 * @returns {object}
 */
export function preprocessStation(validatedStation, usedIds, userConfig = {}) {
  const config = { ...DEFAULT_PREPROCESSING_CONFIG, ...userConfig };
  const stationId = standardizeStationId(
    validatedStation.station,
    usedIds,
    config.stationIdPrefix
  );

  const readings = validatedStation.validatedReadings || [];

  // Compute IQR fences on numeric, non-sentinel readings (or all numeric if few clean ones exist)
  const cleanPool = readings
    .filter(
      (r) =>
        r.rawTelemetryMeter !== null &&
        !r.flags.includes("EXACT_ZERO") &&
        !r.flags.includes("SENTINEL_ONE")
    )
    .map((r) => r.rawTelemetryMeter);

  const poolForIqr =
    cleanPool.length >= config.minPointsForIqr
      ? cleanPool
      : readings
          .filter((r) => r.rawTelemetryMeter !== null)
          .map((r) => r.rawTelemetryMeter);

  const iqrStats = computeIqrStats(poolForIqr, config.iqrMultiplier);

  let validCount = 0;
  let missingCount = 0;
  let duplicateCount = 0;
  let iqrOutlierCount = 0;
  let unusualCount = 0;

  const standardizedRecords = readings.map((r) => {
    const isMissing = r.flags.includes("NON_NUMERIC_VALUE");
    const isDuplicate =
      r.flags.includes("DUPLICATE_RECORD_ID") ||
      r.flags.includes("DUPLICATE_TIMESTAMP");
    const isInvalidTimestamp = r.flags.includes("INVALID_TIMESTAMP");

    let isIqrOutlier = false;
    if (
      iqrStats.available &&
      r.rawTelemetryMeter !== null &&
      (r.rawTelemetryMeter < iqrStats.lowerFence ||
        r.rawTelemetryMeter > iqrStats.upperFence)
    ) {
      isIqrOutlier = true;
    }

    const unusualReasons = [...r.flags];
    if (isIqrOutlier && !unusualReasons.includes("IQR_OUTLIER")) {
      unusualReasons.push("IQR_OUTLIER");
    }

    const hasTelemetryAnomaly = unusualReasons.some((f) =>
      [
        "IQR_OUTLIER",
        "OUT_OF_PLAUSIBLE_RANGE",
        "STATISTICAL_OUTLIER",
        "POSITIVE_TELEMETRY",
        "EXACT_ZERO",
        "SENTINEL_ONE",
      ].includes(f)
    );

    if (isIqrOutlier) iqrOutlierCount += 1;
    if (isMissing) missingCount += 1;
    if (isDuplicate) duplicateCount += 1;
    if (hasTelemetryAnomaly) unusualCount += 1;

    const isCleanValid =
      !isMissing &&
      !isInvalidTimestamp &&
      !isDuplicate &&
      (!config.excludeOutliersInCleanSeries || !hasTelemetryAnomaly);

    if (isCleanValid) validCount += 1;

    return {
      _id: r._id,
      slNo: r.slNo,
      stationId,
      originalStationName: validatedStation.station,
      isoTimestamp: r.isoTime,
      rawTimestamp: r.rawTimestamp,
      dateKey: r.dateKey,
      // Preserve exact original telemetry measurement & column without unit conversion
      measurementColumn: MEASUREMENT_COLUMN_NAME,
      measurementUnit: "meter",
      measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
      rawTelemetryMeter: r.rawTelemetryMeter,
      rawTelemetryStr: r.rawTelemetryStr,
      isMissing,
      isDuplicate,
      isInvalidTimestamp,
      isIqrOutlier,
      isUnusualMeasurement: hasTelemetryAnomaly,
      unusualReasons,
      // Usable flag for clean downstream analytics; original record is ALWAYS retained
      includeInCleanAnalytics: isCleanValid,
    };
  });

  // Prepare clean daily series using only clean valid records (never deleting raw records)
  const dailySeriesInput = standardizedRecords.map((rec) => ({
    dateKey: rec.dateKey,
    rawTelemetryMeter: rec.rawTelemetryMeter,
    usableForAnalytics: rec.includeInCleanAnalytics,
  }));
  const cleanedDailySeries = aggregateToDailySeries(dailySeriesInput);

  return {
    stationId,
    originalStationName: validatedStation.station,
    sourceMetadata: {
      agency: validatedStation.agency,
      state: validatedStation.state,
      stateLgdCode: validatedStation.stateLgdCode,
      district: validatedStation.district,
      districtLgdCode: validatedStation.districtLgdCode,
      tehsilRaw: validatedStation.tehsilRaw,
      tehsilNormalized: validatedStation.tehsilNormalized,
      river: validatedStation.river,
      basin: validatedStation.basin,
      latitude: validatedStation.latitude,
      longitude: validatedStation.longitude,
      rlMsl: validatedStation.rlMsl,
    },
    iqrStats,
    counts: {
      totalRecords: standardizedRecords.length,
      validRecords: validCount,
      missingRecords: missingCount,
      duplicateRecords: duplicateCount,
      invalidTimestampRecords: readings.filter((r) =>
        r.flags.includes("INVALID_TIMESTAMP")
      ).length,
      iqrOutlierRecords: iqrOutlierCount,
      unusualMeasurementRecords: unusualCount,
      cleanedDailyObservations: cleanedDailySeries.length,
    },
    standardizedRecords,
    cleanedDailySeries,
  };
}

/**
 * Runs preprocessing over an already-loaded dataset object.
 *
 * @param {object} loadedDataset - Output of loadGroundwaterDataset() or loadGroundwaterFromString()
 * @param {object} [options]
 * @returns {object}
 */
export function preprocessLoadedDataset(loadedDataset, options = {}) {
  const validated = validateDataset(loadedDataset, options.validationConfig);
  const usedIds = new Set();

  const stations = validated.stations.map((st) =>
    preprocessStation(st, usedIds, options.preprocessingConfig)
  );

  const totals = stations.reduce(
    (acc, st) => {
      acc.totalRecords += st.counts.totalRecords;
      acc.validRecords += st.counts.validRecords;
      acc.missingRecords += st.counts.missingRecords;
      acc.duplicateRecords += st.counts.duplicateRecords;
      acc.invalidTimestampRecords += st.counts.invalidTimestampRecords;
      acc.iqrOutlierRecords += st.counts.iqrOutlierRecords;
      acc.unusualMeasurementRecords += st.counts.unusualMeasurementRecords;
      acc.cleanedDailyObservations += st.counts.cleanedDailyObservations;
      return acc;
    },
    {
      totalRecords: 0,
      validRecords: 0,
      missingRecords: 0,
      duplicateRecords: 0,
      invalidTimestampRecords: 0,
      iqrOutlierRecords: 0,
      unusualMeasurementRecords: 0,
      cleanedDailyObservations: 0,
    }
  );

  const qualityReport = {
    reportGeneratedAt: new Date().toISOString(),
    stage: "Data Preprocessing",
    sourceFile: loadedDataset.sourceFile,
    measurementColumn: MEASUREMENT_COLUMN_NAME,
    measurementUnit: "meter",
    measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
    measurementConventionWarning:
      "Measurement sign convention is not explicitly confirmed in CSV metadata. Values are NOT assumed to be mbgl and are preserved unchanged.",
    stationCount: stations.length,
    totals,
    preprocessingStepsApplied: [
      "Parsed all CSV rows without modifying source file or deleting records.",
      "Standardized Data Acquisition Time from DD-MM-YYYY HH:mm to ISO 8601 UTC strings.",
      "Generated deterministic stationId identifiers while preserving originalStationName.",
      "Detected missing/NaN values and duplicate _id or (Station, Timestamp) records.",
      "Applied Tukey IQR fence (Q1 - 1.5*IQR to Q3 + 1.5*IQR) and telemetry range/sentinel checks to tag unusual measurements without deleting outliers.",
      "Exported cleaned daily summaries and full tagged dataset separately.",
    ],
    stations: stations.map((st) => ({
      stationId: st.stationId,
      originalStationName: st.originalStationName,
      tehsil: st.sourceMetadata.tehsilNormalized,
      latitude: st.sourceMetadata.latitude,
      longitude: st.sourceMetadata.longitude,
      rlMsl: st.sourceMetadata.rlMsl,
      iqrStats: st.iqrStats,
      counts: st.counts,
    })),
  };

  return {
    sourceFile: loadedDataset.sourceFile,
    stationCount: stations.length,
    totals,
    qualityReport,
    stations,
  };
}

/**
 * Writes the separate cleaned dataset (NDJSON + station-wise cleaned daily JSON)
 * and JSON data quality report without modifying the original CSV.
 *
 * @param {object} preprocessedResult - Output of preprocessLoadedDataset()
 * @param {string} [outputDir=DEFAULT_PROCESSED_DIR]
 * @returns {Promise<object>} Paths of generated files
 */
export async function savePreprocessedOutputs(
  preprocessedResult,
  outputDir = DEFAULT_PROCESSED_DIR
) {
  fs.mkdirSync(outputDir, { recursive: true });

  const reportPath = path.join(
    outputDir,
    "preprocessing-quality-report.json"
  );
  const cleanedDatasetPath = path.join(
    outputDir,
    "cleaned-groundwater-dataset.ndjson"
  );
  const cleanedDailyPath = path.join(
    outputDir,
    "cleaned-stations-daily.json"
  );

  fs.writeFileSync(
    reportPath,
    JSON.stringify(preprocessedResult.qualityReport, null, 2),
    "utf8"
  );

  // Write compact station-wise cleaned daily summaries
  const dailyPayload = {
    generatedAt: new Date().toISOString(),
    sourceFile: preprocessedResult.sourceFile,
    measurementColumn: MEASUREMENT_COLUMN_NAME,
    measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
    stationCount: preprocessedResult.stationCount,
    stations: preprocessedResult.stations.map((st) => ({
      stationId: st.stationId,
      originalStationName: st.originalStationName,
      sourceMetadata: st.sourceMetadata,
      iqrStats: st.iqrStats,
      counts: st.counts,
      cleanedDailySeries: st.cleanedDailySeries,
    })),
  };
  fs.writeFileSync(cleanedDailyPath, JSON.stringify(dailyPayload, null, 2), "utf8");

  // Stream all 299k+ standardized records (outliers tagged, not deleted) as NDJSON
  await new Promise((resolvePromise, rejectPromise) => {
    const writeStream = fs.createWriteStream(cleanedDatasetPath, {
      encoding: "utf8",
    });
    writeStream.on("error", rejectPromise);
    writeStream.on("finish", resolvePromise);

    for (const st of preprocessedResult.stations) {
      for (const rec of st.standardizedRecords) {
        writeStream.write(`${JSON.stringify(rec)}\n`);
      }
    }
    writeStream.end();
  });

  return {
    outputDir,
    files: {
      qualityReport: reportPath,
      cleanedDatasetNdjson: cleanedDatasetPath,
      cleanedDailyJson: cleanedDailyPath,
    },
  };
}

/**
 * End-to-end preprocessing runner loading the original CSV and saving outputs.
 * @param {object} [options]
 * @returns {Promise<object>}
 */
export async function runDataPreprocessing(options = {}) {
  const loaded = await loadGroundwaterDataset({
    csvPath: options.csvPath,
    station: options.station,
    maxRows: options.maxRows,
  });

  const preprocessed = preprocessLoadedDataset(loaded, options);
  const saveFiles = options.saveFiles !== false;
  const saved = saveFiles
    ? await savePreprocessedOutputs(preprocessed, options.outputDir)
    : { files: null };

  return {
    ...preprocessed,
    savedFiles: saved.files,
  };
}

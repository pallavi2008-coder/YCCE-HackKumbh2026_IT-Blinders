/**
 * groundwaterAnalytics.js
 *
 * Station-wise Historical Groundwater Analysis Module for JALRAKSHAK.
 *
 * Reads from the preprocessed/cleaned Nagpur dataset (without fabricating readings
 * or converting unconfirmed telemetry units to mbgl) and provides:
 *   1. getAllStations()
 *   2. getStationReadings(stationId)
 *   3. calculateAverage(readings)
 *   4. calculateMinimum(readings)
 *   5. calculateMaximum(readings)
 *   6. calculateLatestReading(readings)
 *   7. calculateHistoricalStatistics(stationId)
 *   8. analyzeAllStations()
 *
 * Also retains analyzeStationGroundwater(), computeLinearRegression(), and roundTo()
 * for downstream forecasting, risk assessment, alerts, and Express integration.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_PROCESSED_DIR,
  aggregateToDailySeries,
} from "./dataValidation.js";
import { MEASUREMENT_COLUMN_NAME } from "./dataLoader.js";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CLEANED_DAILY_PATH = path.resolve(
  CURRENT_DIR,
  "../data/processed/cleaned-stations-daily.json"
);

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_ANALYTICS_CONFIG = {
  stableAnnualRateThresholdMeter: 0.25, // |rate| <= 0.25 m/year treated as Stable
  recentWindowDays: 90,
  // 365 observed days (1 full annual hydrological cycle) is the threshold for full-year trend reliability
  minDaysForFullHistoricalAnalysis: 365,
  minReadingsForBasicStats: 30,
};

let cachedCleanedDataset = null;
let cachedCleanedPath = null;

/**
 * Rounds a finite number cleanly.
 * @param {number} value
 * @param {number} [decimals=3]
 * @returns {number}
 */
export function roundTo(value, decimals = 3) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Clears the in-memory cleaned dataset cache (useful in tests).
 */
export function clearAnalyticsCache() {
  cachedCleanedDataset = null;
  cachedCleanedPath = null;
}

/**
 * Loads the cleaned station-wise daily dataset produced by dataPreprocessing.js.
 * @param {object} [options]
 * @param {string} [options.cleanedDataPath]
 * @param {object} [options.cleanedDataset]
 * @returns {object}
 */
function loadCleanedDataset(options = {}) {
  if (options.cleanedDataset) {
    return options.cleanedDataset;
  }

  const targetPath = options.cleanedDataPath
    ? path.resolve(options.cleanedDataPath)
    : DEFAULT_CLEANED_DAILY_PATH;

  if (cachedCleanedDataset && cachedCleanedPath === targetPath) {
    return cachedCleanedDataset;
  }

  if (!fs.existsSync(targetPath)) {
    throw new Error(
      `Cleaned dataset not found at ${targetPath}. Run preprocessing first (node src/index.js --preprocess).`
    );
  }

  const parsed = JSON.parse(fs.readFileSync(targetPath, "utf8"));
  cachedCleanedDataset = parsed;
  cachedCleanedPath = targetPath;
  return parsed;
}

/**
 * Finds a station inside the cleaned dataset by either standardized stationId
 * (e.g. "NGP-AJANGAON-BK") or originalStationName (e.g. "Ajangaon Bk").
 * @param {string} stationIdOrName
 * @param {object} [options]
 */
function findCleanedStation(stationIdOrName, options = {}) {
  if (!stationIdOrName) return null;
  const dataset = loadCleanedDataset(options);
  const query = String(stationIdOrName).trim().toLowerCase();

  return (
    (dataset.stations || []).find(
      (s) =>
        String(s.stationId || "").toLowerCase() === query ||
        String(s.originalStationName || "").toLowerCase() === query
    ) || null
  );
}

/**
 * Extracts the primary numeric measurement from a daily reading, 6-hourly reading, or number.
 * @param {object|number} item
 * @param {"avg"|"min"|"max"} [mode="avg"]
 * @returns {number|null}
 */
function extractNumericValue(item, mode = "avg") {
  if (typeof item === "number") {
    return Number.isFinite(item) ? item : null;
  }
  if (!item || typeof item !== "object") return null;

  if (mode === "min" && Number.isFinite(item.minMeter)) return item.minMeter;
  if (mode === "max" && Number.isFinite(item.maxMeter)) return item.maxMeter;

  for (const key of ["avgMeter", "averageMeter", "rawTelemetryMeter", "value"]) {
    if (Number.isFinite(item[key])) return item[key];
  }
  return null;
}

/**
 * Extracts timestamp in ms from a reading object for chronological sorting.
 * @param {object} item
 * @returns {number|null}
 */
function extractTimestampMs(item) {
  if (!item || typeof item !== "object") return null;
  if (Number.isFinite(item.timestampMs)) return item.timestampMs;
  if (item.isoTimestamp) {
    const ms = Date.parse(item.isoTimestamp);
    if (Number.isFinite(ms)) return ms;
  }
  if (item.date) {
    const ms = Date.parse(`${item.date}T00:00:00.000Z`);
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

/**
 * Computes Ordinary Least Squares (OLS) linear regression: y = slope * x + intercept.
 * @param {Array<{ x: number, y: number }>} points
 * @returns {{ slope: number, intercept: number, rSquared: number, rmse: number }}
 */
export function computeLinearRegression(points) {
  if (!Array.isArray(points) || points.length === 0) {
    return { slope: 0, intercept: 0, rSquared: 0, rmse: 0 };
  }
  if (points.length === 1) {
    return { slope: 0, intercept: points[0].y, rSquared: 0, rmse: 0 };
  }

  const n = points.length;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += points[i].x;
    sumY += points[i].y;
  }
  const avgX = sumX / n;
  const avgY = sumY / n;

  let numerator = 0;
  let denomX = 0;
  let denomY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = points[i].x - avgX;
    const dy = points[i].y - avgY;
    numerator += dx * dy;
    denomX += dx * dx;
    denomY += dy * dy;
  }

  if (denomX === 0) {
    return { slope: 0, intercept: avgY, rSquared: 0, rmse: 0 };
  }

  const slope = numerator / denomX;
  const intercept = avgY - slope * avgX;

  let sqErrSum = 0;
  for (let i = 0; i < n; i += 1) {
    const predicted = slope * points[i].x + intercept;
    sqErrSum += (points[i].y - predicted) ** 2;
  }
  const rmse = Math.sqrt(sqErrSum / n);

  let rSquared = 0;
  if (denomY > 0) {
    const corr = numerator / Math.sqrt(denomX * denomY);
    rSquared = Math.max(0, Math.min(1, corr * corr));
  }

  return { slope, intercept, rSquared, rmse };
}

/**
 * 3. Calculates the arithmetic mean of numeric readings.
 * Returns null if no valid numeric readings exist (never fabricates 0).
 *
 * @param {Array<object|number>} readings
 * @returns {number|null}
 */
export function calculateAverage(readings) {
  if (!Array.isArray(readings) || readings.length === 0) return null;
  let sum = 0;
  let count = 0;
  for (const item of readings) {
    const val = extractNumericValue(item, "avg");
    if (val !== null) {
      sum += val;
      count += 1;
    }
  }
  return count > 0 ? roundTo(sum / count, 4) : null;
}

/**
 * 4. Calculates the minimum measurement across readings.
 * Uses daily minMeter when available, otherwise avgMeter / rawTelemetryMeter.
 *
 * @param {Array<object|number>} readings
 * @returns {number|null}
 */
export function calculateMinimum(readings) {
  if (!Array.isArray(readings) || readings.length === 0) return null;
  let minVal = Infinity;
  let found = false;
  for (const item of readings) {
    const val = extractNumericValue(item, "min");
    if (val !== null && val < minVal) {
      minVal = val;
      found = true;
    }
  }
  return found ? roundTo(minVal, 4) : null;
}

/**
 * 5. Calculates the maximum measurement across readings.
 * Uses daily maxMeter when available, otherwise avgMeter / rawTelemetryMeter.
 *
 * @param {Array<object|number>} readings
 * @returns {number|null}
 */
export function calculateMaximum(readings) {
  if (!Array.isArray(readings) || readings.length === 0) return null;
  let maxVal = -Infinity;
  let found = false;
  for (const item of readings) {
    const val = extractNumericValue(item, "max");
    if (val !== null && val > maxVal) {
      maxVal = val;
      found = true;
    }
  }
  return found ? roundTo(maxVal, 4) : null;
}

/**
 * 6. Returns the latest available chronological reading from an array.
 *
 * @param {Array<object>} readings
 * @returns {object|null}
 */
export function calculateLatestReading(readings) {
  if (!Array.isArray(readings) || readings.length === 0) return null;

  let latestItem = null;
  let latestMs = -Infinity;

  for (const item of readings) {
    const val = extractNumericValue(item, "avg");
    if (val === null) continue;
    const ms = extractTimestampMs(item);
    if (ms !== null && ms >= latestMs) {
      latestMs = ms;
      latestItem = item;
    } else if (ms === null && latestItem === null) {
      latestItem = item;
    }
  }

  if (!latestItem) return null;

  const value = extractNumericValue(latestItem, "avg");
  return {
    date:
      latestItem.date ||
      latestItem.dateKey ||
      (latestItem.isoTimestamp ? latestItem.isoTimestamp.slice(0, 10) : null),
    valueMeter: roundTo(value, 4),
    minMeter: extractNumericValue(latestItem, "min"),
    maxMeter: extractNumericValue(latestItem, "max"),
    readingCount: latestItem.readingCount ?? 1,
    unit: "meter",
    measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
  };
}

/**
 * Aggregates daily observations into monthly summaries ("YYYY-MM").
 * @param {Array<object>} dailySeries
 */
function computeMonthlySummary(dailySeries) {
  const byMonth = new Map();

  for (const day of dailySeries) {
    const ym = day.date.slice(0, 7);
    if (!byMonth.has(ym)) byMonth.set(ym, []);
    byMonth.get(ym).push(day);
  }

  return [...byMonth.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, days]) => {
      const avgs = days.map((d) => d.avgMeter);
      const mins = days.map((d) =>
        Number.isFinite(d.minMeter) ? d.minMeter : d.avgMeter
      );
      const maxs = days.map((d) =>
        Number.isFinite(d.maxMeter) ? d.maxMeter : d.avgMeter
      );
      const totalReadings = days.reduce(
        (sum, d) => sum + (d.readingCount || 1),
        0
      );

      return {
        month,
        averageMeter: roundTo(
          avgs.reduce((a, b) => a + b, 0) / avgs.length,
          3
        ),
        minMeter: roundTo(Math.min(...mins), 3),
        maxMeter: roundTo(Math.max(...maxs), 3),
        daysObserved: days.length,
        totalReadings,
      };
    });
}

function classifyTelemetryDirection(annualSlopeMeterPerYear, stableThreshold) {
  if (annualSlopeMeterPerYear <= -stableThreshold) {
    return {
      direction: "Declining (More Negative)",
      recoveryOrDecline: "Decline",
      note: "Telemetry value is decreasing (moving further below 0, consistent with falling water level if negative = below surface).",
    };
  }
  if (annualSlopeMeterPerYear >= stableThreshold) {
    return {
      direction: "Rising (Toward 0 / Surface)",
      recoveryOrDecline: "Recovery",
      note: "Telemetry value is increasing (moving closer to 0, consistent with rising water level if negative = below surface).",
    };
  }
  return {
    direction: "Stable",
    recoveryOrDecline: "Stable",
    note: "Annualized change is within the configured stability band.",
  };
}

function evaluateDataSufficiency(dailyCount, validRecords, config) {
  if (dailyCount < config.minReadingsForBasicStats) {
    return {
      hasSufficientHistoricalData: false,
      status: "Insufficient Data",
      dailyObservations: dailyCount,
      validCleanedRecords: validRecords,
      minDaysRequired: config.minDaysForFullHistoricalAnalysis,
      reason: `Only ${dailyCount} observed days available (below basic minimum of ${config.minReadingsForBasicStats} days).`,
    };
  }
  if (dailyCount < config.minDaysForFullHistoricalAnalysis) {
    return {
      hasSufficientHistoricalData: false,
      status: "Partial Historical Coverage (<1 Year)",
      dailyObservations: dailyCount,
      validCleanedRecords: validRecords,
      minDaysRequired: config.minDaysForFullHistoricalAnalysis,
      reason: `Has ${dailyCount} observed days, which is below 1 full annual hydrological cycle (${config.minDaysForFullHistoricalAnalysis} days).`,
    };
  }
  return {
    hasSufficientHistoricalData: true,
    status: "Sufficient",
    dailyObservations: dailyCount,
    validCleanedRecords: validRecords,
    minDaysRequired: config.minDaysForFullHistoricalAnalysis,
    reason: `Covers ${dailyCount} observed days (>= ${config.minDaysForFullHistoricalAnalysis} days).`,
  };
}

/**
 * 1. Lists all monitoring stations from the cleaned dataset with metadata & coverage summary.
 *
 * @param {object} [options]
 * @returns {Array<object>}
 */
export function getAllStations(options = {}) {
  const config = { ...DEFAULT_ANALYTICS_CONFIG, ...options };
  const dataset = loadCleanedDataset(options);

  return (dataset.stations || []).map((st) => {
    const daily = st.cleanedDailySeries || [];
    const sufficiency = evaluateDataSufficiency(
      daily.length,
      st.counts?.validRecords || 0,
      config
    );

    return {
      stationId: st.stationId,
      originalStationName: st.originalStationName,
      tehsil: st.sourceMetadata?.tehsilNormalized || "Unspecified",
      district: st.sourceMetadata?.district || "Nagpur",
      state: st.sourceMetadata?.state || "Maharashtra",
      agency: st.sourceMetadata?.agency || "Maharashtra GW",
      latitude: st.sourceMetadata?.latitude ?? null,
      longitude: st.sourceMetadata?.longitude ?? null,
      rlMsl: st.sourceMetadata?.rlMsl ?? null,
      totalRawReadings: st.counts?.totalRecords || 0,
      validCleanedReadings: st.counts?.validRecords || 0,
      dailyObservations: daily.length,
      startDate: daily[0]?.date || null,
      endDate: daily[daily.length - 1]?.date || null,
      ...sufficiency,
    };
  });
}

/**
 * 2. Retrieves cleaned chronological historical readings for a single station
 *    by either stationId (e.g. "NGP-CHACHER") or originalStationName ("Chacher").
 *
 * @param {string} stationId
 * @param {object} [options]
 * @returns {object|null}
 */
export function getStationReadings(stationId, options = {}) {
  const st = findCleanedStation(stationId, options);
  if (!st) return null;

  const readings = st.cleanedDailySeries || [];
  return {
    stationId: st.stationId,
    originalStationName: st.originalStationName,
    sourceMetadata: st.sourceMetadata,
    measurementColumn: MEASUREMENT_COLUMN_NAME,
    measurementUnit: "meter",
    measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
    totalRawReadings: st.counts?.totalRecords || 0,
    validCleanedReadings: st.counts?.validRecords || 0,
    dailyObservationCount: readings.length,
    readings,
  };
}

/**
 * Computes full historical statistics, date-wise stats, monthly stats, and linear trend
 * directly from a station's cleaned daily series.
 *
 * @param {object} cleanedStation
 * @param {object} config
 * @returns {object}
 */
function buildStatisticsForCleanedStation(cleanedStation, config) {
  const dailySeries = cleanedStation.cleanedDailySeries || [];
  const counts = cleanedStation.counts || {};
  const sufficiency = evaluateDataSufficiency(
    dailySeries.length,
    counts.validRecords || 0,
    config
  );

  const avgMeter = calculateAverage(dailySeries);
  const minMeter = calculateMinimum(dailySeries);
  const maxMeter = calculateMaximum(dailySeries);
  const latestReading = calculateLatestReading(dailySeries);

  let minDate = null;
  let maxDate = null;
  for (const d of dailySeries) {
    const dMin = extractNumericValue(d, "min");
    const dMax = extractNumericValue(d, "max");
    if (minDate === null && dMin !== null && roundTo(dMin, 4) === minMeter) {
      minDate = d.date;
    }
    if (maxDate === null && dMax !== null && roundTo(dMax, 4) === maxMeter) {
      maxDate = d.date;
    }
  }

  let trend = {
    slopePerDayMeter: 0,
    interceptMeter: 0,
    annualizedRateMeterPerYear: 0,
    recentWindowDays: config.recentWindowDays,
    recentWindowRateMeterPerYear: 0,
    rSquared: 0,
    rmseMeter: 0,
    direction: "Insufficient Data",
    recoveryOrDecline: "Insufficient Data",
    note: sufficiency.reason,
  };

  let monthlyWithTrend = computeMonthlySummary(dailySeries);

  if (dailySeries.length >= 2) {
    const startMs = dailySeries[0].timestampMs;
    const latestMs = dailySeries[dailySeries.length - 1].timestampMs;
    const regPoints = dailySeries.map((d) => ({
      x: (d.timestampMs - startMs) / MS_PER_DAY,
      y: d.avgMeter,
    }));
    const fullReg = computeLinearRegression(regPoints);
    const annualRate = fullReg.slope * 365.25;

    const cutoffMs = latestMs - config.recentWindowDays * MS_PER_DAY;
    const recentDays = dailySeries.filter((d) => d.timestampMs >= cutoffMs);
    let recentAnnualRate = annualRate;
    if (recentDays.length >= 7) {
      const rStart = recentDays[0].timestampMs;
      const recentReg = computeLinearRegression(
        recentDays.map((d) => ({
          x: (d.timestampMs - rStart) / MS_PER_DAY,
          y: d.avgMeter,
        }))
      );
      recentAnnualRate = recentReg.slope * 365.25;
    }

    const directionInfo = classifyTelemetryDirection(
      annualRate,
      config.stableAnnualRateThresholdMeter
    );

    trend = {
      slopePerDayMeter: roundTo(fullReg.slope, 5),
      interceptMeter: roundTo(fullReg.intercept, 3),
      annualizedRateMeterPerYear: roundTo(annualRate, 3),
      recentWindowDays: config.recentWindowDays,
      recentWindowRateMeterPerYear: roundTo(recentAnnualRate, 3),
      rSquared: roundTo(fullReg.rSquared, 3),
      rmseMeter: roundTo(fullReg.rmse, 3),
      ...directionInfo,
    };

    monthlyWithTrend = monthlyWithTrend.map((m) => {
      const midMs = Date.parse(`${m.month}-15T00:00:00.000Z`);
      const elapsedDays = (midMs - startMs) / MS_PER_DAY;
      return {
        ...m,
        trendLineMeter: roundTo(
          fullReg.slope * elapsedDays + fullReg.intercept,
          3
        ),
      };
    });
  }

  return {
    stationId: cleanedStation.stationId,
    station: cleanedStation.originalStationName,
    originalStationName: cleanedStation.originalStationName,
    sourceMetadata: cleanedStation.sourceMetadata,
    measurementColumn: MEASUREMENT_COLUMN_NAME,
    measurementUnit: "meter",
    measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
    dataSufficiency: sufficiency,
    counts: {
      totalRawReadings: counts.totalRecords || 0,
      validCleanedReadings: counts.validRecords || 0,
      missingReadings: counts.missingRecords || 0,
      duplicateReadings: counts.duplicateRecords || 0,
      unusualReadings: counts.unusualMeasurementRecords || 0,
      dailyObservations: dailySeries.length,
    },
    statistics: {
      averageMeter: avgMeter,
      minimumMeter: minMeter,
      minimumDate: minDate,
      maximumMeter: maxMeter,
      maximumDate: maxDate,
      rangeMeter:
        minMeter !== null && maxMeter !== null
          ? roundTo(maxMeter - minMeter, 4)
          : null,
      latestReading,
      startDate: dailySeries[0]?.date || null,
      endDate: dailySeries[dailySeries.length - 1]?.date || null,
    },
    trend,
    dateWiseStats: dailySeries.map((d) => ({
      date: d.date,
      averageMeter: d.avgMeter,
      minMeter: d.minMeter,
      maxMeter: d.maxMeter,
      readingCount: d.readingCount,
    })),
    monthlyStats: monthlyWithTrend,
  };
}

/**
 * 7. Computes comprehensive historical statistics for a single station using the cleaned dataset.
 *
 * @param {string} stationId - Standardized stationId or original station name
 * @param {object} [options]
 * @returns {object|null}
 */
export function calculateHistoricalStatistics(stationId, options = {}) {
  const config = { ...DEFAULT_ANALYTICS_CONFIG, ...options };
  const cleanedStation = findCleanedStation(stationId, options);
  if (!cleanedStation) return null;
  return buildStatisticsForCleanedStation(cleanedStation, config);
}

/**
 * Legacy-compatible single-station analyzer used by the in-memory validated dataset pipeline.
 * @param {object} validatedStation
 * @param {object} [userConfig]
 * @returns {object}
 */
export function analyzeStationGroundwater(validatedStation, userConfig = {}) {
  const config = { ...DEFAULT_ANALYTICS_CONFIG, ...userConfig };
  const rawReadings = validatedStation.validatedReadings || [];
  const dailySeries = aggregateToDailySeries(rawReadings);
  const monthlySeries = computeMonthlySummary(dailySeries);

  const rawNums = rawReadings
    .map((r) => r.rawTelemetryMeter)
    .filter((v) => v !== null && Number.isFinite(v));

  const rawNumericStats =
    rawNums.length > 0
      ? {
          count: rawNums.length,
          minMeter: roundTo(Math.min(...rawNums), 3),
          maxMeter: roundTo(Math.max(...rawNums), 3),
          averageMeter: roundTo(
            rawNums.reduce((a, b) => a + b, 0) / rawNums.length,
            3
          ),
        }
      : { count: 0, minMeter: null, maxMeter: null, averageMeter: null };

  if (dailySeries.length === 0) {
    return {
      station: validatedStation.station,
      agency: validatedStation.agency,
      district: validatedStation.district,
      tehsil: validatedStation.tehsilNormalized,
      latitude: validatedStation.latitude,
      longitude: validatedStation.longitude,
      rlMsl: validatedStation.rlMsl,
      measurementUnit: "meter (raw telemetry)",
      measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
      dataQuality: validatedStation.dataQuality,
      rawNumericStats,
      usableStats: {
        dayCount: 0,
        startDate: null,
        endDate: null,
        latestMeter: null,
        averageMeter: null,
        minMeter: null,
        maxMeter: null,
        rangeMeter: null,
      },
      trend: {
        slopePerDayMeter: 0,
        annualizedRateMeterPerYear: 0,
        recentWindowRateMeterPerYear: 0,
        rSquared: 0,
        direction: "Insufficient Data",
        recoveryOrDecline: "Insufficient Data",
      },
      dailySeries: [],
      monthlySeries: [],
    };
  }

  const startMs = dailySeries[0].timestampMs;
  const latest = dailySeries[dailySeries.length - 1];
  const avgUsable = calculateAverage(dailySeries);
  const minUsable = calculateMinimum(dailySeries);
  const maxUsable = calculateMaximum(dailySeries);

  const regPoints = dailySeries.map((d) => ({
    x: (d.timestampMs - startMs) / MS_PER_DAY,
    y: d.avgMeter,
  }));
  const fullReg = computeLinearRegression(regPoints);
  const annualRate = fullReg.slope * 365.25;

  const cutoffMs = latest.timestampMs - config.recentWindowDays * MS_PER_DAY;
  const recentDays = dailySeries.filter((d) => d.timestampMs >= cutoffMs);
  let recentAnnualRate = annualRate;
  if (recentDays.length >= 7) {
    const rStart = recentDays[0].timestampMs;
    const recentReg = computeLinearRegression(
      recentDays.map((d) => ({
        x: (d.timestampMs - rStart) / MS_PER_DAY,
        y: d.avgMeter,
      }))
    );
    recentAnnualRate = recentReg.slope * 365.25;
  }

  const directionInfo = classifyTelemetryDirection(
    annualRate,
    config.stableAnnualRateThresholdMeter
  );

  const monthlyWithTrend = monthlySeries.map((m) => {
    const midMs = Date.parse(`${m.month}-15T00:00:00.000Z`);
    const elapsedDays = (midMs - startMs) / MS_PER_DAY;
    return {
      ...m,
      trendLineMeter: roundTo(fullReg.slope * elapsedDays + fullReg.intercept, 3),
    };
  });

  return {
    station: validatedStation.station,
    agency: validatedStation.agency,
    district: validatedStation.district,
    tehsil: validatedStation.tehsilNormalized,
    latitude: validatedStation.latitude,
    longitude: validatedStation.longitude,
    rlMsl: validatedStation.rlMsl,
    measurementUnit: "meter (raw telemetry)",
    measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
    dataQuality: validatedStation.dataQuality,
    rawNumericStats,
    usableStats: {
      dayCount: dailySeries.length,
      startDate: dailySeries[0].date,
      endDate: latest.date,
      latestMeter: roundTo(latest.avgMeter, 3),
      averageMeter: roundTo(avgUsable, 3),
      minMeter: roundTo(minUsable, 3),
      maxMeter: roundTo(maxUsable, 3),
      rangeMeter: roundTo(maxUsable - minUsable, 3),
    },
    trend: {
      slopePerDayMeter: roundTo(fullReg.slope, 5),
      interceptMeter: roundTo(fullReg.intercept, 3),
      annualizedRateMeterPerYear: roundTo(annualRate, 3),
      recentWindowDays: config.recentWindowDays,
      recentWindowRateMeterPerYear: roundTo(recentAnnualRate, 3),
      rSquared: roundTo(fullReg.rSquared, 3),
      rmseMeter: roundTo(fullReg.rmse, 3),
      ...directionInfo,
    },
    dailySeries,
    monthlySeries: monthlyWithTrend,
  };
}

/**
 * 8. Analyzes all available monitoring stations.
 *
 * Supports:
 *  - analyzeAllStations() or analyzeAllStations(options) -> analyzes the cleaned dataset on disk
 *  - analyzeAllStations(validatedDataset, analyticsConfig) -> legacy pipeline compatibility
 *
 * @param {object} [inputOrOptions={}]
 * @param {object} [analyticsConfig={}]
 * @returns {object}
 */
export function analyzeAllStations(inputOrOptions = {}, analyticsConfig = {}) {
  // Legacy mode when passed output of validateDataset()
  if (
    inputOrOptions &&
    Array.isArray(inputOrOptions.stations) &&
    inputOrOptions.stations[0]?.validatedReadings
  ) {
    const stationResults = inputOrOptions.stations.map((st) =>
      analyzeStationGroundwater(st, analyticsConfig)
    );
    const activeStations = stationResults.filter(
      (s) => s.usableStats.dayCount > 0
    );
    const districtLatestAvg =
      activeStations.length > 0
        ? roundTo(
            activeStations.reduce((sum, s) => sum + s.usableStats.latestMeter, 0) /
              activeStations.length,
            3
          )
        : null;

    return {
      sourceFile: inputOrOptions.sourceFile,
      measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
      stationCount: stationResults.length,
      activeStationCount: activeStations.length,
      districtLatestAverageMeter: districtLatestAvg,
      summary: inputOrOptions.summary,
      stations: stationResults,
    };
  }

  // Cleaned-dataset mode: analyzeAllStations()
  const config = { ...DEFAULT_ANALYTICS_CONFIG, ...inputOrOptions };
  const dataset = loadCleanedDataset(inputOrOptions);
  const stationReports = (dataset.stations || []).map((st) =>
    buildStatisticsForCleanedStation(st, config)
  );

  const sufficientStations = stationReports.filter(
    (s) => s.dataSufficiency.hasSufficientHistoricalData
  );
  const insufficientStations = stationReports
    .filter((s) => !s.dataSufficiency.hasSufficientHistoricalData)
    .map((s) => ({
      stationId: s.stationId,
      originalStationName: s.originalStationName,
      dailyObservations: s.counts.dailyObservations,
      totalRawReadings: s.counts.totalRawReadings,
      status: s.dataSufficiency.status,
      reason: s.dataSufficiency.reason,
    }));

  const latestValues = stationReports
    .map((s) => s.statistics.latestReading?.valueMeter)
    .filter((v) => v !== null && v !== undefined && Number.isFinite(v));

  const averageAcrossStations =
    latestValues.length > 0
      ? roundTo(
          latestValues.reduce((a, b) => a + b, 0) / latestValues.length,
          3
        )
      : null;

  return {
    generatedAt: new Date().toISOString(),
    sourceFile: dataset.sourceFile,
    measurementColumn: MEASUREMENT_COLUMN_NAME,
    measurementUnit: "meter",
    measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
    totalStations: stationReports.length,
    sufficientDataStationsCount: sufficientStations.length,
    insufficientDataStationsCount: insufficientStations.length,
    insufficientDataStations: insufficientStations,
    districtSummary: {
      latestDistrictAverageMeter: averageAcrossStations,
      totalCleanedDailyObservations: stationReports.reduce(
        (sum, s) => sum + s.counts.dailyObservations,
        0
      ),
      totalValidCleanedReadings: stationReports.reduce(
        (sum, s) => sum + s.counts.validCleanedReadings,
        0
      ),
      totalRawReadings: stationReports.reduce(
        (sum, s) => sum + s.counts.totalRawReadings,
        0
      ),
    },
    stations: stationReports,
  };
}

/**
 * Saves station-wise historical analytics reports as structured JSON in data/processed/.
 *
 * @param {object} [options]
 * @returns {object}
 */
export function saveHistoricalAnalyticsReport(options = {}) {
  const outputDir = options.outputDir || DEFAULT_PROCESSED_DIR;
  fs.mkdirSync(outputDir, { recursive: true });

  const fullReport = analyzeAllStations(options);

  // Save compact summary (without repeating 71k daily points) + full station-wise report
  const summaryPath = path.join(
    outputDir,
    "station-wise-historical-summary.json"
  );
  const fullReportPath = path.join(
    outputDir,
    "station-wise-historical-analysis.json"
  );

  const compactPayload = {
    ...fullReport,
    stations: fullReport.stations.map((st) => ({
      stationId: st.stationId,
      originalStationName: st.originalStationName,
      sourceMetadata: st.sourceMetadata,
      measurementUnit: st.measurementUnit,
      measurementConvention: st.measurementConvention,
      dataSufficiency: st.dataSufficiency,
      counts: st.counts,
      statistics: st.statistics,
      trend: st.trend,
      monthlyStats: st.monthlyStats,
    })),
  };

  fs.writeFileSync(summaryPath, JSON.stringify(compactPayload, null, 2), "utf8");
  fs.writeFileSync(fullReportPath, JSON.stringify(fullReport, null, 2), "utf8");

  return {
    outputDir,
    files: {
      historicalSummary: summaryPath,
      historicalFullAnalysis: fullReportPath,
    },
    report: fullReport,
  };
}

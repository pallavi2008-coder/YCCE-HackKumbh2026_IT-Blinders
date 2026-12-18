/**
 * groundwaterAnalytics.js
 *
 * Computes station-wise and district-level groundwater statistics, daily/monthly
 * aggregations, Ordinary Least Squares (OLS) linear regression, and decline/recovery rates.
 *
 * MEASUREMENT CONVENTION NOTICE:
 * All calculations preserve the original CSV units ("meter" in
 * 'Groundwater Level Telemetry 6 Hourly (meter)') without silently negating
 * or converting to mbgl. Negative slopes indicate telemetry moving further below
 * 0; positive slopes indicate telemetry moving upward toward 0.
 */

import { aggregateToDailySeries } from "./dataValidation.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_ANALYTICS_CONFIG = {
  stableAnnualRateThresholdMeter: 0.25, // |rate| <= 0.25 m/year treated as Stable
  recentWindowDays: 90, // Window used to compute short-term decline/recovery rate
};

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
 * Computes Ordinary Least Squares (OLS) linear regression: y = slope * x + intercept.
 * Returns slope, intercept, rSquared, and residual RMSE.
 *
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
 * Computes raw numeric summary across all numeric readings (including suspect rows)
 * so raw extremes and anomalies remain visible.
 * @param {Array<object>} validatedReadings
 */
function computeRawNumericStats(validatedReadings) {
  const nums = validatedReadings
    .map((r) => r.rawTelemetryMeter)
    .filter((v) => v !== null && Number.isFinite(v));

  if (nums.length === 0) {
    return { count: 0, minMeter: null, maxMeter: null, averageMeter: null };
  }

  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const v of nums) {
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }

  return {
    count: nums.length,
    minMeter: roundTo(min, 3),
    maxMeter: roundTo(max, 3),
    averageMeter: roundTo(sum / nums.length, 3),
  };
}

/**
 * Aggregates daily readings into monthly buckets ("YYYY-MM") for compact Recharts charts.
 * @param {Array<object>} dailySeries
 */
function computeMonthlySummary(dailySeries) {
  const byMonth = new Map();

  for (const day of dailySeries) {
    const ym = day.date.slice(0, 7);
    if (!byMonth.has(ym)) byMonth.set(ym, []);
    byMonth.get(ym).push(day.avgMeter);
  }

  return [...byMonth.entries()].map(([month, vals]) => ({
    month,
    averageMeter: roundTo(vals.reduce((a, b) => a + b, 0) / vals.length, 3),
    minMeter: roundTo(Math.min(...vals), 3),
    maxMeter: roundTo(Math.max(...vals), 3),
    daysObserved: vals.length,
  }));
}

/**
 * Classifies telemetry trend direction without assuming unconfirmed mbgl units.
 * @param {number} annualSlopeMeterPerYear
 * @param {number} stableThreshold
 */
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

/**
 * Runs complete historical analytics for a single validated station.
 *
 * @param {object} validatedStation - Output of validateStationData()
 * @param {object} [userConfig]
 * @returns {object}
 */
export function analyzeStationGroundwater(validatedStation, userConfig = {}) {
  const config = { ...DEFAULT_ANALYTICS_CONFIG, ...userConfig };
  const rawReadings = validatedStation.validatedReadings || [];
  const rawNumericStats = computeRawNumericStats(rawReadings);
  const dailySeries = aggregateToDailySeries(rawReadings);
  const monthlySeries = computeMonthlySummary(dailySeries);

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
  const dailyAvgs = dailySeries.map((d) => d.avgMeter);
  const minUsable = Math.min(...dailySeries.map((d) => d.minMeter));
  const maxUsable = Math.max(...dailySeries.map((d) => d.maxMeter));
  const avgUsable = dailyAvgs.reduce((a, b) => a + b, 0) / dailyAvgs.length;

  // OLS Linear Regression over actual elapsed days so missing days don't skew the slope
  const regressionPoints = dailySeries.map((d) => ({
    x: (d.timestampMs - startMs) / MS_PER_DAY,
    y: d.avgMeter,
  }));
  const fullReg = computeLinearRegression(regressionPoints);
  const annualRate = fullReg.slope * 365.25;

  // Recent window trend (e.g., last 90 days) for current decline/recovery momentum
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

  // Attach linear regression trendline value to monthly series for Recharts plotting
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
 * Analyzes all validated stations across Nagpur district.
 * @param {object} validatedDataset - Output of validateDataset()
 * @param {object} [analyticsConfig]
 * @returns {object}
 */
export function analyzeAllStations(validatedDataset, analyticsConfig = {}) {
  const stationResults = (validatedDataset?.stations || []).map((st) =>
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
    sourceFile: validatedDataset.sourceFile,
    measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
    stationCount: stationResults.length,
    activeStationCount: activeStations.length,
    districtLatestAverageMeter: districtLatestAvg,
    summary: validatedDataset.summary,
    stations: stationResults,
  };
}

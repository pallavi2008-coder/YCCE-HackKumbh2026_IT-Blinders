/**
 * forecasting.js
 *
 * Explainable 7-day and 30-day groundwater telemetry forecasting, gated by strict
 * data-quality checks so sparse or corrupted stations are never given misleading forecasts.
 *
 * MODEL EXPLANATION:
 * Uses a damped blended linear trend:
 *   blendedSlope = (0.70 * recent180DaySlope) + (0.30 * fullHistorySlope)
 * anchored to the station's latest observed daily reading, with a 90% prediction
 * interval derived from the recent-window Residual Root Mean Squared Error (RMSE).
 */

import { computeLinearRegression, roundTo } from "./groundwaterAnalytics.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_FORECAST_CONFIG = {
  minUsableDays: 45, // Minimum clean daily observations required to forecast
  minValidRatio: 0.5, // Minimum fraction of non-suspect readings
  trendWindowDays: 180, // Recent window for capturing seasonal trajectory
  recentSlopeWeight: 0.7, // Weight given to recent trend vs. full history
  dampingPerDay: 0.985, // Gentle damping over 30 days to avoid runaway extrapolation
  zMultiplier90Pct: 1.645, // 90% prediction interval multiplier
};

/**
 * Adds N days to a "YYYY-MM-DD" string and returns "YYYY-MM-DD".
 * @param {string} dateStr
 * @param {number} daysToAdd
 * @returns {string}
 */
function addDays(dateStr, daysToAdd) {
  const ms = Date.parse(`${dateStr}T00:00:00.000Z`);
  const dt = new Date(ms + daysToAdd * MS_PER_DAY);
  return dt.toISOString().slice(0, 10);
}

/**
 * Generates explainable 7-day and 30-day forecasts for a single analyzed station.
 *
 * @param {object} stationAnalytics - Output of analyzeStationGroundwater()
 * @param {object} [userConfig]
 * @returns {object}
 */
export function forecastStation(stationAnalytics, userConfig = {}) {
  const config = { ...DEFAULT_FORECAST_CONFIG, ...userConfig };
  const dailySeries = stationAnalytics?.dailySeries || [];
  const quality = stationAnalytics?.dataQuality || { validRatio: 0 };

  // Data-quality gating: never fabricate forecasts for insufficient or heavily corrupted stations
  if (dailySeries.length < config.minUsableDays) {
    return {
      station: stationAnalytics?.station || "UNKNOWN",
      forecastAvailable: false,
      confidence: "Insufficient Data",
      reason: `Only ${dailySeries.length} usable daily observations available (minimum ${config.minUsableDays} required).`,
      measurementUnit: "meter (raw telemetry)",
      forecast7Day: [],
      forecast30Day: [],
    };
  }

  if (quality.validRatio < config.minValidRatio) {
    return {
      station: stationAnalytics.station,
      forecastAvailable: false,
      confidence: "Low Quality Gate",
      reason: `Valid reading ratio (${roundTo(quality.validRatio * 100, 1)}%) is below threshold (${roundTo(config.minValidRatio * 100, 1)}%).`,
      measurementUnit: "meter (raw telemetry)",
      forecast7Day: [],
      forecast30Day: [],
    };
  }

  const latest = dailySeries[dailySeries.length - 1];
  const cutoffMs = latest.timestampMs - config.trendWindowDays * MS_PER_DAY;
  const recentWindow = dailySeries.filter((d) => d.timestampMs >= cutoffMs);
  const windowToUse = recentWindow.length >= 14 ? recentWindow : dailySeries;

  const wStartMs = windowToUse[0].timestampMs;
  const recentReg = computeLinearRegression(
    windowToUse.map((d) => ({
      x: (d.timestampMs - wStartMs) / MS_PER_DAY,
      y: d.avgMeter,
    }))
  );

  const fullSlope = stationAnalytics.trend?.slopePerDayMeter || 0;
  const wRecent = config.recentSlopeWeight;
  const blendedSlopePerDay = wRecent * recentReg.slope + (1 - wRecent) * fullSlope;

  // Use recent RMSE (with small floor) for honest uncertainty bounds
  const rmse = Math.max(0.05, recentReg.rmse);

  let confidence = "Moderate";
  if (dailySeries.length >= 365 && quality.validRatio >= 0.9 && recentReg.rSquared >= 0.35) {
    confidence = "High";
  } else if (quality.validRatio < 0.75 || dailySeries.length < 120) {
    confidence = "Low";
  }

  const forecast30Day = [];
  let cumulativeDelta = 0;

  for (let day = 1; day <= 30; day += 1) {
    // Damped daily step prevents unrealistic straight-line extrapolation on seasonal curves
    cumulativeDelta += blendedSlopePerDay * config.dampingPerDay ** (day - 1);
    const predicted = latest.avgMeter + cumulativeDelta;
    const margin = config.zMultiplier90Pct * rmse * Math.sqrt(1 + day / 14);

    forecast30Day.push({
      dayOffset: day,
      date: addDays(latest.date, day),
      predictedMeter: roundTo(predicted, 3),
      lowerBoundMeter: roundTo(predicted - margin, 3),
      upperBoundMeter: roundTo(predicted + margin, 3),
    });
  }

  const forecast7Day = forecast30Day.slice(0, 7);
  const forecast15Day = forecast30Day.slice(0, 15);

  return {
    station: stationAnalytics.station,
    forecastAvailable: true,
    confidence,
    baselineDate: latest.date,
    baselineMeter: roundTo(latest.avgMeter, 3),
    measurementUnit: "meter (raw telemetry)",
    modelDetails: {
      algorithm: "Damped Blended Linear Trend (OLS)",
      recentWindowDays: windowToUse.length,
      recentSlopePerDayMeter: roundTo(recentReg.slope, 5),
      fullHistorySlopePerDayMeter: roundTo(fullSlope, 5),
      blendedSlopePerDayMeter: roundTo(blendedSlopePerDay, 5),
      recentRSquared: roundTo(recentReg.rSquared, 3),
      recentRmseMeter: roundTo(rmse, 3),
      explanation: `Blends ${Math.round(wRecent * 100)}% recent ${windowToUse.length}-day slope (${roundTo(recentReg.slope, 4)} m/day) with ${Math.round((1 - wRecent) * 100)}% full-history slope (${roundTo(fullSlope, 4)} m/day), anchored at ${latest.date} (${roundTo(latest.avgMeter, 2)} m).`,
    },
    summary7DayEnd: forecast7Day[forecast7Day.length - 1],
    summary15DayEnd: forecast15Day[forecast15Day.length - 1],
    summary30DayEnd: forecast30Day[forecast30Day.length - 1],
    forecast7Day,
    forecast15Day,
    forecast30Day,
  };
}

/**
 * Evaluates forecast accuracy on held-out historical daily readings using MAE and RMSE.
 * Never fabricates errors: returns null metrics if insufficient history exists for a split.
 *
 * @param {object} stationAnalytics
 * @param {number} [horizonDays=15]
 * @param {object} [userConfig]
 * @returns {object}
 */
export function evaluateForecastBacktest(
  stationAnalytics,
  horizonDays = 15,
  userConfig = {}
) {
  const config = { ...DEFAULT_FORECAST_CONFIG, ...userConfig };
  const dailySeries = stationAnalytics?.dailySeries || [];
  const holdoutCount = Math.min(30, Math.max(7, Number(horizonDays) || 15));

  if (dailySeries.length < config.minUsableDays + holdoutCount) {
    return {
      evaluated: false,
      holdoutDays: 0,
      maeMeter: null,
      rmseMeter: null,
      note: `Need at least ${config.minUsableDays + holdoutCount} daily points for held-out evaluation (found ${dailySeries.length}).`,
    };
  }

  const trainSeries = dailySeries.slice(0, dailySeries.length - holdoutCount);
  const testSeries = dailySeries.slice(dailySeries.length - holdoutCount);

  const startMs = trainSeries[0].timestampMs;
  const trainReg = computeLinearRegression(
    trainSeries.map((d) => ({
      x: (d.timestampMs - startMs) / MS_PER_DAY,
      y: d.avgMeter,
    }))
  );

  const trainAnalytics = {
    ...stationAnalytics,
    dailySeries: trainSeries,
    trend: {
      ...(stationAnalytics.trend || {}),
      slopePerDayMeter: trainReg.slope,
    },
  };

  const backtestForecast = forecastStation(trainAnalytics, config);
  if (!backtestForecast.forecastAvailable) {
    return {
      evaluated: false,
      holdoutDays: 0,
      maeMeter: null,
      rmseMeter: null,
      note: backtestForecast.reason,
    };
  }

  const predByDate = new Map(
    backtestForecast.forecast30Day.map((p) => [p.date, p.predictedMeter])
  );

  let absSum = 0;
  let sqSum = 0;
  let matched = 0;

  for (const actual of testSeries) {
    const pred = predByDate.get(actual.date);
    if (pred === undefined) continue;
    const err = pred - actual.avgMeter;
    absSum += Math.abs(err);
    sqSum += err * err;
    matched += 1;
  }

  if (matched === 0) {
    return {
      evaluated: false,
      holdoutDays: 0,
      maeMeter: null,
      rmseMeter: null,
      note: "No overlapping held-out dates for backtest comparison.",
    };
  }

  return {
    evaluated: true,
    holdoutDays: matched,
    maeMeter: roundTo(absSum / matched, 3),
    rmseMeter: roundTo(Math.sqrt(sqSum / matched), 3),
    note: `Evaluated against last ${matched} held-out historical daily readings (${testSeries[0].date} to ${testSeries[testSeries.length - 1].date}).`,
  };
}

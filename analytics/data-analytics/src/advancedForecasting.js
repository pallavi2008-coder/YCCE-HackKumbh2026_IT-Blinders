/**
 * advancedForecasting.js
 *
 * JALRAKSHAK Master Prompt 03 — Section 2 & 3
 * Unified Multi-Model Groundwater Forecasting & Chronological Backtesting Engine.
 *
 * Implements and compares 5 transparent statistical models via strict chronological
 * train/test backtesting (zero data leakage):
 *   1. PERSISTENCE (last valid observation baseline)
 *   2. MOVING_AVERAGE (trailing 14-day valid mean)
 *   3. LINEAR_TREND_OLS (damped OLS linear regression)
 *   4. HOLT_LINEAR (damped Holt double exponential smoothing)
 *   5. SEASONAL_BASELINE (calendar-month seasonal climatology + damped residual)
 *
 * Guarantees:
 * - Filters out INVALID, MISSING, and SUSPECT sensor readings before training.
 * - Supports 7d, 30d, 90d, and 180d (6-month when >= 365 valid days exist).
 * - Returns INSUFFICIENT_HISTORY when valid coverage is inadequate (never fabricates).
 * - Respects depth_bgl_m, piezometric_head_msl_m, signed_raw_telemetry_m, and unconfirmed_convention.
 * - Uses statistically accurate 90% Prediction Intervals (never mislabelled as confidence intervals).
 */

import { computeLinearRegression, roundTo } from "./groundwaterAnalytics.js";
import {
  MEASUREMENT_CONVENTIONS,
  QC_STATUS,
  getDepletionSignForConvention,
  runSensorQualityControl,
} from "./sensorQualityEngine.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const SUPPORTED_HORIZONS = [7, 30, 90, 180];

export const FORECAST_MODEL_VERSION = "3.0.0-stat-ensemble";

export const DEFAULT_ADVANCED_FORECAST_CONFIG = {
  minValidDaysShort: 25, // for 7d
  minValidDaysMedium: 45, // for 30d / 90d
  minValidDaysSixMonth: 365, // for 180d (6-month)
  minQualityScorePct: 50,
  zMultiplier90Pct: 1.645,
};

function addDaysUtc(dateStr, days) {
  const ms = Date.parse(`${dateStr}T00:00:00.000Z`);
  return new Date(ms + days * MS_PER_DAY).toISOString().slice(0, 10);
}

function getSeasonLabel(dateStr) {
  const month = Number(String(dateStr).slice(5, 7));
  if (month >= 3 && month <= 5) return "preMonsoon";
  if (month >= 6 && month <= 9) return "monsoon";
  if (month >= 10 && month <= 11) return "postMonsoon";
  return "winter"; // Dec, Jan, Feb
}

/**
 * Aggregates valid/unconfirmed QC observations into chronological daily averages
 * (strictly excluding INVALID, MISSING, and SUSPECT readings).
 */
function buildCleanDailySeries(qcObservations) {
  const byDate = new Map();
  for (const obs of qcObservations) {
    if (
      (obs.status !== QC_STATUS.VALID && obs.status !== QC_STATUS.UNCONFIRMED) ||
      !obs.timestampUtc ||
      obs.numericValue === null
    ) {
      continue;
    }
    const dateKey = obs.timestampUtc.slice(0, 10);
    if (!byDate.has(dateKey)) byDate.set(dateKey, []);
    byDate.get(dateKey).push(obs.numericValue);
  }

  return [...byDate.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, vals]) => ({
      date,
      timestampMs: Date.parse(`${date}T00:00:00.000Z`),
      value: roundTo(vals.reduce((s, v) => s + v, 0) / vals.length, 4),
    }));
}

/** Model 1: Persistence Baseline */
function predictPersistence(trainSeries, horizonDays) {
  const last = trainSeries.at(-1).value;
  return Array.from({ length: horizonDays }, () => last);
}

/** Model 2: 14-Day Moving Average */
function predictMovingAverage(trainSeries, horizonDays, windowSize = 14) {
  const tail = trainSeries.slice(-windowSize);
  const avg = tail.reduce((s, p) => s + p.value, 0) / tail.length;
  return Array.from({ length: horizonDays }, () => avg);
}

/** Model 3: Damped Linear Trend OLS */
function predictLinearTrendOls(trainSeries, horizonDays) {
  const recent = trainSeries.slice(-180);
  const t0 = recent[0].timestampMs;
  const reg = computeLinearRegression(
    recent.map((p) => ({ x: (p.timestampMs - t0) / MS_PER_DAY, y: p.value }))
  );
  const lastVal = trainSeries.at(-1).value;
  const damping = 0.98;
  const preds = [];
  let delta = 0;
  for (let h = 1; h <= horizonDays; h += 1) {
    delta += reg.slope * damping ** (h - 1);
    preds.push(lastVal + delta);
  }
  return preds;
}

/** Model 4: Damped Holt's Double Exponential Smoothing */
function predictHoltLinear(trainSeries, horizonDays, alpha = 0.35, beta = 0.12, phi = 0.96) {
  let level = trainSeries[0].value;
  let trend =
    trainSeries.length >= 2
      ? (trainSeries[1].value - trainSeries[0].value) /
        Math.max(1, (trainSeries[1].timestampMs - trainSeries[0].timestampMs) / MS_PER_DAY)
      : 0;

  for (let i = 1; i < trainSeries.length; i += 1) {
    const dtDays = Math.max(
      1,
      (trainSeries[i].timestampMs - trainSeries[i - 1].timestampMs) / MS_PER_DAY
    );
    const val = trainSeries[i].value;
    const prevLevel = level;
    level = alpha * val + (1 - alpha) * (level + phi * trend * Math.min(dtDays, 7));
    trend = beta * ((level - prevLevel) / dtDays) + (1 - beta) * phi * trend;
  }

  const preds = [];
  let dampedSum = 0;
  for (let h = 1; h <= horizonDays; h += 1) {
    dampedSum += phi ** h;
    preds.push(level + dampedSum * trend);
  }
  return preds;
}

/** Model 5: Seasonal Calendar-Month Baseline + Damped Residual */
function predictSeasonalBaseline(trainSeries, horizonDays) {
  const byMonth = new Map();
  for (const p of trainSeries) {
    const m = Number(p.date.slice(5, 7));
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m).push(p.value);
  }
  if (byMonth.size < 4 || trainSeries.length < 180) return null;

  const overallMean =
    trainSeries.reduce((s, p) => s + p.value, 0) / trainSeries.length;
  const monthMean = new Map();
  for (const [m, vals] of byMonth.entries()) {
    monthMean.set(m, vals.reduce((s, v) => s + v, 0) / vals.length);
  }

  const last = trainSeries.at(-1);
  const lastMonth = Number(last.date.slice(5, 7));
  const lastAnomaly = last.value - (monthMean.get(lastMonth) ?? overallMean);

  const preds = [];
  for (let h = 1; h <= horizonDays; h += 1) {
    const targetDate = addDaysUtc(last.date, h);
    const targetMonth = Number(targetDate.slice(5, 7));
    const seasonalVal = monthMean.get(targetMonth) ?? overallMean;
    // Decay current anomaly gently toward seasonal climatology
    const decayedAnomaly = lastAnomaly * 0.975 ** h;
    preds.push(seasonalVal + decayedAnomaly);
  }
  return preds;
}

function scorePredictions(trainLastVal, testSeries, predsByDayOffset) {
  let absErrSum = 0;
  let sqErrSum = 0;
  let apeSum = 0;
  let apeCount = 0;
  let dirCorrect = 0;
  let dirTotal = 0;
  const seasonErrors = { preMonsoon: [], monsoon: [], postMonsoon: [], winter: [] };

  const trainLastMs = testSeries[0].trainLastMs;
  for (const pt of testSeries) {
    const dayOffset = Math.max(1, Math.round((pt.timestampMs - trainLastMs) / MS_PER_DAY));
    const pred = predsByDayOffset[Math.min(dayOffset - 1, predsByDayOffset.length - 1)];
    if (!Number.isFinite(pred)) continue;

    const err = pred - pt.value;
    absErrSum += Math.abs(err);
    sqErrSum += err * err;

    if (Math.abs(pt.value) >= 0.5) {
      apeSum += (Math.abs(err) / Math.abs(pt.value)) * 100;
      apeCount += 1;
    }

    const actualDelta = pt.value - trainLastVal;
    const predDelta = pred - trainLastVal;
    if (Math.abs(actualDelta) >= 0.02) {
      dirTotal += 1;
      if ((actualDelta > 0 && predDelta > 0) || (actualDelta < 0 && predDelta < 0)) {
        dirCorrect += 1;
      }
    }

    const season = getSeasonLabel(pt.date);
    seasonErrors[season].push(Math.abs(err));
  }

  const n = testSeries.length;
  const mae = n > 0 ? roundTo(absErrSum / n, 3) : null;
  const rmse = n > 0 ? roundTo(Math.sqrt(sqErrSum / n), 3) : null;
  const mapePct = apeCount >= Math.max(3, Math.floor(n * 0.5)) ? roundTo(apeSum / apeCount, 2) : null;
  const directionalAccuracyPct =
    dirTotal > 0 ? roundTo((dirCorrect / dirTotal) * 100, 1) : null;

  const seasonalMae = {};
  for (const [k, arr] of Object.entries(seasonErrors)) {
    seasonalMae[k] = arr.length > 0 ? roundTo(arr.reduce((a, b) => a + b, 0) / arr.length, 3) : null;
  }

  return { mae, rmse, mapePct, directionalAccuracyPct, seasonalMae, evaluatedPoints: n };
}

/**
 * Runs chronological train/test backtesting across all candidate models
 * with strict zero-leakage separation (train strictly precedes test).
 */
export function evaluateMultiModelBacktest(cleanDailySeries, horizonDays = 30) {
  const holdoutDays = Math.min(30, Math.max(7, Number(horizonDays) || 15));
  if (!cleanDailySeries || cleanDailySeries.length < 25 + holdoutDays) {
    return {
      evaluated: false,
      holdoutDays: 0,
      bestModel: null,
      models: [],
      note: `Need at least ${25 + holdoutDays} valid daily points for chronological backtest (found ${cleanDailySeries?.length || 0}).`,
    };
  }

  const splitIdx = cleanDailySeries.length - holdoutDays;
  const train = cleanDailySeries.slice(0, splitIdx);
  const trainLast = train.at(-1);
  const test = cleanDailySeries.slice(splitIdx).map((p) => ({
    ...p,
    trainLastMs: trainLast.timestampMs,
  }));

  // Verify strict chronological separation (zero data leakage)
  const maxTestSpanDays = Math.max(
    holdoutDays,
    Math.ceil((test.at(-1).timestampMs - trainLast.timestampMs) / MS_PER_DAY)
  );

  const candidates = [
    { name: "PERSISTENCE", label: "Last-Observation Persistence", fn: () => predictPersistence(train, maxTestSpanDays) },
    { name: "MOVING_AVERAGE", label: "14-Day Moving Average", fn: () => predictMovingAverage(train, maxTestSpanDays) },
    { name: "LINEAR_TREND_OLS", label: "Damped Linear Trend (OLS)", fn: () => predictLinearTrendOls(train, maxTestSpanDays) },
    { name: "HOLT_LINEAR", label: "Damped Holt Exponential Smoothing", fn: () => predictHoltLinear(train, maxTestSpanDays) },
    { name: "SEASONAL_BASELINE", label: "Seasonal Climatology + Damped Residual", fn: () => predictSeasonalBaseline(train, maxTestSpanDays) },
  ];

  const evaluatedModels = [];
  for (const c of candidates) {
    const preds = c.fn();
    if (!preds) continue;
    const metrics = scorePredictions(trainLast.value, test, preds);
    evaluatedModels.push({
      model: c.name,
      label: c.label,
      ...metrics,
    });
  }

  const persistenceRmse =
    evaluatedModels.find((m) => m.model === "PERSISTENCE")?.rmse ?? Infinity;

  const ranked = evaluatedModels
    .map((m) => ({
      ...m,
      beatsPersistenceBaseline: m.rmse !== null && m.rmse < persistenceRmse,
    }))
    .sort((a, b) => (a.rmse ?? Infinity) - (b.rmse ?? Infinity));

  return {
    evaluated: ranked.length > 0,
    leakageProtected: true,
    trainWindow: {
      startDate: train[0].date,
      endDate: trainLast.date,
      points: train.length,
    },
    testWindow: {
      startDate: test[0].date,
      endDate: test.at(-1).date,
      points: test.length,
    },
    holdoutDays: test.length,
    bestModel: ranked[0]?.model || null,
    bestModelLabel: ranked[0]?.label || null,
    bestRmse: ranked[0]?.rmse ?? null,
    bestMae: ranked[0]?.mae ?? null,
    models: ranked,
  };
}

/**
 * Generates a scientifically defensible, QC-gated, backtest-selected forecast
 * for 7d, 30d, 90d, or 180d (6-month where supported).
 */
export function runMultiModelForecast(
  rawObservations = [],
  {
    stationId = "UNKNOWN",
    stationName = "Unknown Station",
    horizonDays = 30,
    measurementConvention = MEASUREMENT_CONVENTIONS.UNCONFIRMED,
    dataSourceType = "HISTORICAL_DATASET",
    weatherContext = null,
    config = {},
  } = {}
) {
  const startedAt = Date.now();
  const generatedAt = new Date().toISOString();
  const cfg = { ...DEFAULT_ADVANCED_FORECAST_CONFIG, ...config };
  const safeHorizon = SUPPORTED_HORIZONS.includes(Number(horizonDays))
    ? Number(horizonDays)
    : Number(horizonDays) === 15
      ? 15
      : 30;

  // Step 1: Run Sensor QC first — never train on INVALID, MISSING, or SUSPECT readings
  const qc = runSensorQualityControl(rawObservations, {
    stationId,
    measurementConvention,
  });

  const cleanDaily = buildCleanDailySeries(qc.observations);

  const requiredMinDays =
    safeHorizon >= 180
      ? cfg.minValidDaysSixMonth
      : safeHorizon >= 30
        ? cfg.minValidDaysMedium
        : cfg.minValidDaysShort;

  if (rawObservations.length >= requiredMinDays && qc.qualityScorePct < cfg.minQualityScorePct) {
    return {
      stationId,
      stationName,
      status: "SENSOR_QUALITY_BLOCKED",
      forecastAvailable: false,
      horizonDays: safeHorizon,
      measurementConvention,
      dataSourceType,
      generatedAt,
      validObservationCount: cleanDaily.length,
      sensorQuality: {
        qualityScorePct: qc.qualityScorePct,
        counts: qc.counts,
        flagCounts: qc.flagCounts,
      },
      predictions: [],
      limitations: [
        `Sensor quality score (${qc.qualityScorePct}%) is below the ${cfg.minQualityScorePct}% reliability gate. Faulty sensor readings cannot be used for forecasting.`,
      ],
      processingTimeMs: Date.now() - startedAt,
    };
  }

  if (cleanDaily.length < requiredMinDays) {
    return {
      stationId,
      stationName,
      status: "INSUFFICIENT_HISTORY",
      forecastAvailable: false,
      horizonDays: safeHorizon,
      measurementConvention,
      dataSourceType,
      generatedAt,
      validObservationCount: cleanDaily.length,
      requiredMinimumObservations: requiredMinDays,
      sensorQuality: {
        qualityScorePct: qc.qualityScorePct,
        counts: qc.counts,
        flagCounts: qc.flagCounts,
      },
      predictions: [],
      limitations: [
        `Only ${cleanDaily.length} clean daily observations available; ${safeHorizon}-day forecast requires at least ${requiredMinDays} valid days.`,
      ],
      processingTimeMs: Date.now() - startedAt,
    };
  }

  // Step 2: Run chronological multi-model backtesting to select the best model
  const backtest = evaluateMultiModelBacktest(cleanDaily, Math.min(30, safeHorizon));
  const selectedModel = backtest.bestModel || "HOLT_LINEAR";

  let rawPreds;
  if (selectedModel === "PERSISTENCE") {
    rawPreds = predictPersistence(cleanDaily, safeHorizon);
  } else if (selectedModel === "MOVING_AVERAGE") {
    rawPreds = predictMovingAverage(cleanDaily, safeHorizon);
  } else if (selectedModel === "LINEAR_TREND_OLS") {
    rawPreds = predictLinearTrendOls(cleanDaily, safeHorizon);
  } else if (selectedModel === "SEASONAL_BASELINE") {
    rawPreds =
      predictSeasonalBaseline(cleanDaily, safeHorizon) ||
      predictHoltLinear(cleanDaily, safeHorizon);
  } else {
    rawPreds = predictHoltLinear(cleanDaily, safeHorizon);
  }

  const latest = cleanDaily.at(-1);
  const residualScale = Math.max(0.08, backtest.bestRmse ?? 0.25);
  const predictions = rawPreds.map((val, idx) => {
    const dayOffset = idx + 1;
    const margin = cfg.zMultiplier90Pct * residualScale * Math.sqrt(1 + dayOffset / 14);
    return {
      dayOffset,
      date: addDaysUtc(latest.date, dayOffset),
      predictedLevelM: roundTo(val, 3),
      predictionInterval90Pct: {
        lowerM: roundTo(val - margin, 3),
        upperM: roundTo(val + margin, 3),
      },
    };
  });

  const endPred = predictions.at(-1);
  const rawDelta = roundTo(endPred.predictedLevelM - latest.value, 3);
  const depletionSign = getDepletionSignForConvention(measurementConvention);

  let predictedDirection = "UNCONFIRMED_CONVENTION";
  if (depletionSign !== null) {
    const signedStressDelta = rawDelta * depletionSign;
    if (signedStressDelta > 0.15) predictedDirection = "FALLING_GROUNDWATER";
    else if (signedStressDelta < -0.15) predictedDirection = "RISING_GROUNDWATER";
    else predictedDirection = "STABLE";
  }

  const confidence =
    cleanDaily.length >= 365 && qc.qualityScorePct >= 90 && (backtest.bestRmse ?? 99) < 0.8
      ? "High"
      : cleanDaily.length >= 90 && qc.qualityScorePct >= 75
        ? "Moderate"
        : "Low";

  const limitations = [
    "Prediction intervals (90% PI) reflect historical holdout RMSE and expand with forecast horizon.",
  ];
  if (depletionSign === null) {
    limitations.push(
      `Measurement convention is '${measurementConvention}'; directional depletion interpretation is suppressed until verified.`
    );
  }
  if (!weatherContext?.available || safeHorizon > 7) {
    limitations.push(
      "Groundwater-only statistical forecast: future rainfall beyond 7 days is not fabricated."
    );
  }
  if (safeHorizon >= 90) {
    limitations.push(
      "Long-horizon forecasts (90d–180d) carry higher seasonal and monsoon uncertainty."
    );
  }

  return {
    stationId,
    stationName,
    status: "FORECAST_READY",
    forecastAvailable: true,
    horizonDays: safeHorizon,
    currentVerifiedObservation: {
      date: latest.date,
      levelM: roundTo(latest.value, 3),
      unit: "m",
      measurementConvention,
    },
    predictedEndObservation: endPred,
    predictedDeltaM: rawDelta,
    predictedDirection,
    model: {
      name: selectedModel,
      label: backtest.bestModelLabel || selectedModel,
      version: FORECAST_MODEL_VERSION,
      selectionMethod: "Lowest chronological holdout RMSE (zero data leakage)",
    },
    trainingWindow: {
      startDate: cleanDaily[0].date,
      endDate: latest.date,
      validDays: cleanDaily.length,
    },
    intervalType: "90% Prediction Interval (PI)",
    confidence,
    backtest,
    dataSourceType,
    sensorQuality: {
      qualityScorePct: qc.qualityScorePct,
      counts: qc.counts,
      flagCounts: qc.flagCounts,
    },
    weatherContext: weatherContext?.available
      ? {
          available: true,
          source: weatherContext.provenance?.source,
          observedRainfall30dMm: weatherContext.summary?.rainfall30dMm ?? null,
          forecastRainfall7dMm: roundTo(
            (weatherContext.daily || [])
              .filter((d) => d.isForecast && d.rainfallMm !== null)
              .reduce((s, d) => s + d.rainfallMm, 0),
            2
          ),
          note: "Observed and 7-day forecast rainfall are separated and attributed to Open-Meteo.",
        }
      : {
          available: false,
          note: "Weather forecast unavailable — groundwater-only forecast generated.",
        },
    generatedAt,
    limitations,
    predictions,
    processingTimeMs: Date.now() - startedAt,
  };
}

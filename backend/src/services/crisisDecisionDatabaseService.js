import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DATA_PROVENANCE_TYPES,
  MEASUREMENT_CONVENTIONS,
} from "../config/rbac.js";
import { supabase } from "../config/supabase.js";
import { fetchMeteorologicalContext } from "./meteorologicalService.js";
import { stationMatchesJurisdiction } from "./forecastingDatabaseService.js";
import {
  roundTo,
  runMultiModelForecast,
  evaluateStationCrisisDecision,
  evaluateWarningAction,
} from "../../../analytics/data-analytics/src/index.js";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROCESSED_TIMESERIES_PATH = path.resolve(
  CURRENT_DIR,
  "../../../analytics/data-analytics/data/processed/historical-daily-timeseries.json"
);

let processedByNameCache = null;

function getProcessedMap() {
  if (processedByNameCache) return processedByNameCache;
  const map = new Map();
  if (fs.existsSync(PROCESSED_TIMESERIES_PATH)) {
    const json = JSON.parse(fs.readFileSync(PROCESSED_TIMESERIES_PATH, "utf8"));
    for (const st of json.stations || []) {
      map.set(String(st.station || "").trim().toLowerCase(), st);
    }
  }
  processedByNameCache = map;
  return map;
}

/**
 * Loads batched stations + readings once (avoiding N+1 queries) and merges
 * historical Nagpur daily series with live Supabase station_readings.
 */
async function loadBatchedStationsAndSeries({ stationId = null, limit = 105 } = {}) {
  let stQuery = supabase.from("stations").select("*").order("id");
  if (stationId) stQuery = stQuery.eq("id", stationId);
  else stQuery = stQuery.limit(limit);

  let rdQuery = supabase
    .from("station_readings")
    .select("station_id, measured_at, level_m")
    .order("measured_at", { ascending: true });
  if (stationId) rdQuery = rdQuery.eq("station_id", stationId);

  const [stRes, rdRes] = await Promise.all([stQuery, rdQuery]);
  if (stRes.error) throw new Error(stRes.error.message);

  const readingsByStation = new Map();
  for (const r of rdRes.data || []) {
    if (!readingsByStation.has(r.station_id)) readingsByStation.set(r.station_id, []);
    readingsByStation.get(r.station_id).push(r);
  }

  const processedMap = getProcessedMap();

  return (stRes.data || []).map((st) => {
    const processed = processedMap.get(String(st.name || "").trim().toLowerCase());
    const liveList = readingsByStation.get(st.id) || [];

    const byDate = new Map();
    for (const d of processed?.dailySeries || []) {
      if (!Number.isFinite(Number(d.avgMeter))) continue;
      byDate.set(d.date, {
        stationId: st.id,
        timestamp: `${d.date}T00:00:00.000Z`,
        value: Number(d.avgMeter),
      });
    }
    for (const r of liveList) {
      const dateStr = String(r.measured_at).slice(0, 10);
      if (!Number.isFinite(Number(r.level_m))) continue;
      byDate.set(dateStr, {
        stationId: st.id,
        timestamp: new Date(r.measured_at).toISOString(),
        value: Number(r.level_m),
      });
    }

    const observations = [...byDate.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([, o]) => o);

    const hasNegative = observations.some((o) => o.value < 0);
    const measurementConvention = hasNegative
      ? MEASUREMENT_CONVENTIONS.SIGNED_RAW_TELEMETRY_M
      : st.measurement_convention || MEASUREMENT_CONVENTIONS.DEPTH_BGL_M;

    const dataSourceType =
      liveList.length > 0
        ? DATA_PROVENANCE_TYPES.LIVE_EXTERNAL
        : (processed?.dailySeries?.length || 0) > 0
          ? DATA_PROVENANCE_TYPES.HISTORICAL_DATASET
          : DATA_PROVENANCE_TYPES.UNAVAILABLE;

    return {
      station: st,
      observations,
      measurementConvention,
      dataSourceType,
      liveCount: liveList.length,
      historicalCount: processed?.dailySeries?.length || 0,
    };
  });
}

/**
 * Multi-model forecast + chronological backtesting for a single station (7, 15, 30, 90, 180 days).
 */
export async function getStationMultiModelForecast(stationId, { horizonDays = 30 } = {}) {
  const [bundles, weather] = await Promise.all([
    loadBatchedStationsAndSeries({ stationId }),
    fetchMeteorologicalContext({ pastDays: 30, forecastDays: 7 }),
  ]);

  const item = bundles[0];
  if (!item) return null;

  const forecast = runMultiModelForecast(item.observations, {
    stationId: item.station.id,
    stationName: item.station.name,
    horizonDays: Number(horizonDays) || 30,
    measurementConvention: item.measurementConvention,
    dataSourceType: item.dataSourceType,
    weatherContext: weather,
  });

  return {
    station: {
      id: item.station.id,
      name: item.station.name,
      tehsil: item.station.tehsil,
      location: item.station.location,
      lat: Number(item.station.lat),
      lng: Number(item.station.lng),
      currentDepthBglM: Number(item.station.current_level_m),
      risk: item.station.risk,
      sensorStatus: item.station.sensor_status,
      lastMeasurement: item.station.last_measurement,
    },
    historicalCoverage: {
      liveReadingsCount: item.liveCount,
      historicalDailyCount: item.historicalCount,
      totalCombinedDays: item.observations.length,
      supportsSixMonthForecast: item.observations.length >= 365,
    },
    forecast,
  };
}

/**
 * District-wide model backtesting comparison across Nagpur stations.
 */
export async function getDistrictForecastPerformance({ limit = 25, horizonDays = 30 } = {}) {
  const startedAt = Date.now();
  const bundles = await loadBatchedStationsAndSeries({ limit });

  const modelStats = new Map();
  let evaluatedStations = 0;
  let insufficientHistoryStations = 0;
  const stationLeaders = [];

  for (const b of bundles) {
    const fc = runMultiModelForecast(b.observations, {
      stationId: b.station.id,
      stationName: b.station.name,
      horizonDays: Number(horizonDays) || 30,
      measurementConvention: b.measurementConvention,
      dataSourceType: b.dataSourceType,
    });

    if (!fc.forecastAvailable || !fc.backtest?.evaluated) {
      insufficientHistoryStations += 1;
      continue;
    }

    evaluatedStations += 1;
    stationLeaders.push({
      stationId: b.station.id,
      stationName: b.station.name,
      tehsil: b.station.tehsil,
      validDays: fc.trainingWindow.validDays,
      selectedModel: fc.model.name,
      bestRmse: fc.backtest.bestRmse,
      bestMae: fc.backtest.bestMae,
      confidence: fc.confidence,
    });

    for (const m of fc.backtest.models || []) {
      if (!modelStats.has(m.model)) {
        modelStats.set(m.model, {
          model: m.model,
          label: m.label,
          wins: 0,
          evaluatedCount: 0,
          rmseSum: 0,
          maeSum: 0,
          beatsBaselineCount: 0,
        });
      }
      const stat = modelStats.get(m.model);
      stat.evaluatedCount += 1;
      if (m.model === fc.backtest.bestModel) stat.wins += 1;
      if (Number.isFinite(m.rmse)) stat.rmseSum += m.rmse;
      if (Number.isFinite(m.mae)) stat.maeSum += m.mae;
      if (m.beatsPersistenceBaseline) stat.beatsBaselineCount += 1;
    }
  }

  const leaderboard = [...modelStats.values()]
    .map((s) => ({
      model: s.model,
      label: s.label,
      wins: s.wins,
      evaluatedStations: s.evaluatedCount,
      avgRmseM: s.evaluatedCount ? roundTo(s.rmseSum / s.evaluatedCount, 3) : null,
      avgMaeM: s.evaluatedCount ? roundTo(s.maeSum / s.evaluatedCount, 3) : null,
      beatsPersistencePct: s.evaluatedCount
        ? roundTo((s.beatsBaselineCount / s.evaluatedCount) * 100, 1)
        : 0,
    }))
    .sort((a, b) => (a.avgRmseM ?? Infinity) - (b.avgRmseM ?? Infinity));

  return {
    generatedAt: new Date().toISOString(),
    horizonDays: Number(horizonDays) || 30,
    analyzedStations: bundles.length,
    evaluatedStations,
    insufficientHistoryStations,
    leakageProtected: true,
    leaderboard,
    stationSamples: stationLeaders.slice(0, 15),
    processingTimeMs: Date.now() - startedAt,
  };
}

/**
 * Full explainable Crisis Decision Profile for a single station.
 */
export async function evaluateStationRiskProfile(stationId, { horizonDays = 30 } = {}) {
  const [bundles, weather, alertsRes] = await Promise.all([
    loadBatchedStationsAndSeries({ stationId }),
    fetchMeteorologicalContext({ pastDays: 30, forecastDays: 7 }),
    supabase.from("alerts").select("*").eq("station_id", stationId),
  ]);

  const item = bundles[0];
  if (!item) return null;

  const decisionProfile = evaluateStationCrisisDecision(item.observations, {
    stationId: item.station.id,
    stationName: item.station.name,
    tehsil: item.station.tehsil,
    measurementConvention: item.measurementConvention,
    dataSourceType: item.dataSourceType,
    moderateThresholdM: Number(item.station.moderate_threshold_m),
    criticalThresholdM: Number(item.station.critical_threshold_m),
    weatherContext: weather,
    horizonDays: Number(horizonDays) || 30,
  });

  const warningAction = evaluateWarningAction(decisionProfile, alertsRes.data || []);

  return {
    decisionProfile,
    warningAction,
  };
}

/**
 * District / jurisdiction-scoped Early-Warning Evaluation separating
 * SENSOR_QUALITY warnings from AQUIFER_DEPLETION warnings.
 */
export async function getDistrictEarlyWarnings({
  horizonDays = 30,
  limit = 30,
  jurisdictions = [],
  scoped = false,
} = {}) {
  const startedAt = Date.now();
  const [bundles, weather, alertsRes] = await Promise.all([
    loadBatchedStationsAndSeries({ limit }),
    fetchMeteorologicalContext({ pastDays: 30, forecastDays: 7 }),
    supabase.from("alerts").select("*").neq("status", "Resolved"),
  ]);

  const filteredBundles = scoped
    ? bundles.filter((b) => stationMatchesJurisdiction(b.station, jurisdictions))
    : bundles;

  const activeAlerts = alertsRes.data || [];
  const aquiferWarnings = [];
  const sensorQualityWarnings = [];
  const conventionWarnings = [];
  const riskCounts = {};

  for (const b of filteredBundles) {
    const profile = evaluateStationCrisisDecision(b.observations, {
      stationId: b.station.id,
      stationName: b.station.name,
      tehsil: b.station.tehsil,
      measurementConvention: b.measurementConvention,
      dataSourceType: b.dataSourceType,
      moderateThresholdM: Number(b.station.moderate_threshold_m),
      criticalThresholdM: Number(b.station.critical_threshold_m),
      weatherContext: weather,
      horizonDays: Number(horizonDays) || 30,
    });

    riskCounts[profile.riskLevel] = (riskCounts[profile.riskLevel] || 0) + 1;
    const warningAction = evaluateWarningAction(profile, activeAlerts);

    const entry = {
      stationId: profile.stationId,
      stationName: profile.stationName,
      tehsil: profile.tehsil,
      riskLevel: profile.riskLevel,
      riskScore: profile.riskScore,
      stressType: profile.stressType,
      alertCategory: profile.alertCategory,
      confidence: profile.confidence,
      humanVerificationRequired: profile.humanVerificationRequired,
      contributingFactors: profile.contributingFactors,
      recommendedAction: profile.recommendedNextAction,
      intervention: profile.intervention,
      forecastSummary: profile.forecastSummary,
      warningAction,
      dataSourceType: profile.dataSourceType,
      measurementConvention: profile.measurementConvention,
      generatedAt: profile.generatedAt,
    };

    if (profile.alertCategory === "SENSOR_QUALITY") {
      sensorQualityWarnings.push(entry);
    } else if (profile.alertCategory === "CONVENTION_UNCONFIRMED") {
      conventionWarnings.push(entry);
    } else if (profile.alertCategory === "AQUIFER_DEPLETION") {
      aquiferWarnings.push(entry);
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    horizonDays: Number(horizonDays) || 30,
    evaluatedStations: filteredBundles.length,
    riskCounts,
    weatherContext: weather.available
      ? {
          available: true,
          source: weather.provenance.source,
          rainfall7dMm: weather.summary.rainfall7dMm,
          rainfall30dMm: weather.summary.rainfall30dMm,
          precipitationTrend: weather.summary.precipitationTrend,
        }
      : { available: false },
    counts: {
      aquiferDepletionWarnings: aquiferWarnings.length,
      sensorQualityWarnings: sensorQualityWarnings.length,
      conventionUnconfirmedWarnings: conventionWarnings.length,
    },
    aquiferDepletionWarnings: aquiferWarnings,
    sensorQualityWarnings,
    conventionUnconfirmedWarnings: conventionWarnings,
    processingTimeMs: Date.now() - startedAt,
  };
}

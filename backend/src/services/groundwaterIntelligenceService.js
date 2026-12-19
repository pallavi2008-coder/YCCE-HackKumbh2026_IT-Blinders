import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DATA_PROVENANCE_TYPES,
  MEASUREMENT_CONVENTIONS,
} from "../config/rbac.js";
import { checkSupabaseHealth, supabase } from "../config/supabase.js";
import { fetchMeteorologicalContext } from "./meteorologicalService.js";
import { getIngestionStatus } from "./dwlrIngestionService.js";
import {
  computeLinearRegression,
  roundTo,
  runSensorQualityControl,
  classifyGroundwaterCondition,
} from "../../../analytics/data-analytics/src/index.js";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROCESSED_TIMESERIES_PATH = path.resolve(
  CURRENT_DIR,
  "../../../analytics/data-analytics/data/processed/historical-daily-timeseries.json"
);

let processedCache = null;

function getProcessedHistoricalMap() {
  if (processedCache) return processedCache;
  const map = new Map();
  if (fs.existsSync(PROCESSED_TIMESERIES_PATH)) {
    const json = JSON.parse(fs.readFileSync(PROCESSED_TIMESERIES_PATH, "utf8"));
    for (const st of json.stations || []) {
      map.set(String(st.station || "").trim().toLowerCase(), st);
    }
  }
  processedCache = map;
  return map;
}

function classifySeason(monthIndexZeroBased) {
  // Indian hydrogeological seasons: Pre-monsoon (Mar-May), Monsoon (Jun-Sep), Post-monsoon (Oct-Feb)
  const m = monthIndexZeroBased + 1;
  if (m >= 3 && m <= 5) return "preMonsoon";
  if (m >= 6 && m <= 9) return "monsoon";
  return "postMonsoon";
}

function pearsonCorrelation(xs, ys) {
  if (!xs || !ys || xs.length !== ys.length || xs.length < 5) return null;
  const n = xs.length;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  if (denX === 0 || denY === 0) return null;
  return roundTo(num / Math.sqrt(denX * denY), 3);
}

/**
 * Loads combined historical + live Supabase readings for a single station,
 * preserving raw values and provenance separately.
 */
async function loadStationSeries(stationRow) {
  const { data: liveReadings } = await supabase
    .from("station_readings")
    .select("measured_at, level_m")
    .eq("station_id", stationRow.id)
    .order("measured_at", { ascending: true });

  const processedMap = getProcessedHistoricalMap();
  const processed = processedMap.get(String(stationRow.name || "").trim().toLowerCase());

  const byDate = new Map();
  for (const d of processed?.dailySeries || []) {
    if (!Number.isFinite(Number(d.avgMeter))) continue;
    byDate.set(d.date, {
      timestamp: `${d.date}T00:00:00.000Z`,
      date: d.date,
      value: Number(d.avgMeter),
      sourceType: DATA_PROVENANCE_TYPES.HISTORICAL_DATASET,
    });
  }

  for (const r of liveReadings || []) {
    const dateKey = String(r.measured_at).slice(0, 10);
    if (!Number.isFinite(Number(r.level_m))) continue;
    byDate.set(dateKey, {
      timestamp: new Date(r.measured_at).toISOString(),
      date: dateKey,
      value: Number(r.level_m),
      sourceType: DATA_PROVENANCE_TYPES.LIVE_EXTERNAL,
    });
  }

  const combined = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const hasLiveReadings = (liveReadings || []).length > 0;
  const hasHistorical = Boolean(processed?.dailySeries?.length);

  // Determine honest measurement convention:
  // `station_readings` & processed Nagpur CSV store original signed telemetry (often negative)
  // whereas `stations.current_level_m` stores positive depth_bgl_m.
  const hasNegativeValues = combined.some((pt) => pt.value < 0);
  const seriesConvention = hasNegativeValues
    ? MEASUREMENT_CONVENTIONS.SIGNED_RAW_TELEMETRY_M
    : stationRow.measurement_convention || MEASUREMENT_CONVENTIONS.DEPTH_BGL_M;

  return {
    combined,
    liveCount: (liveReadings || []).length,
    historicalCount: processed?.dailySeries?.length || 0,
    hasLiveReadings,
    hasHistorical,
    seriesConvention,
  };
}

/**
 * Computes full Master Prompt 02 Phase 5 Station Groundwater Analytics + Phase 2/3 Sensor QC
 * + Phase 4 Open-Meteo Rainfall Context.
 */
export async function computeStationIntelligence(stationId) {
  const { data: station, error } = await supabase
    .from("stations")
    .select("*")
    .eq("id", stationId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!station) return null;

  const [seriesBundle, weather] = await Promise.all([
    loadStationSeries(station),
    fetchMeteorologicalContext({
      latitude: Number(station.lat),
      longitude: Number(station.lng),
      pastDays: 30,
      forecastDays: 7,
    }),
  ]);

  const { combined, liveCount, historicalCount, hasLiveReadings, seriesConvention } =
    seriesBundle;

  // Sensor QC & Depletion vs. Sensor Failure classification on the recent 60 observations
  const recentForQc = combined.slice(-60).map((pt) => ({
    stationId: station.id,
    timestamp: pt.timestamp,
    value: pt.value,
  }));

  const sensorQc = runSensorQualityControl(recentForQc, {
    stationId: station.id,
    measurementConvention: seriesConvention,
  });

  const conditionAssessment = classifyGroundwaterCondition(recentForQc, {
    stationId: station.id,
    measurementConvention: seriesConvention,
  });

  // Historical OLS trend on combined series
  const t0 = combined.length > 0 ? Date.parse(combined[0].timestamp) : 0;
  const regPts = combined.map((pt) => ({
    x: (Date.parse(pt.timestamp) - t0) / (24 * 3600 * 1000),
    y: pt.value,
  }));
  const ols = computeLinearRegression(regPts);
  const annualizedSlope = roundTo(ols.slope * 365.25, 3);

  // Seasonal comparison
  const seasonBuckets = { preMonsoon: [], monsoon: [], postMonsoon: [] };
  for (const pt of combined) {
    const dt = new Date(pt.timestamp);
    if (!Number.isNaN(dt.getTime())) {
      seasonBuckets[classifySeason(dt.getUTCMonth())].push(pt.value);
    }
  }
  const avgBucket = (arr) =>
    arr.length ? roundTo(arr.reduce((a, b) => a + b, 0) / arr.length, 3) : null;

  // Rainfall-groundwater correlation over overlapping dates
  const weatherByDate = new Map(
    (weather.daily || [])
      .filter((d) => !d.isForecast && d.rainfallMm !== null)
      .map((d) => [d.date, d.rainfallMm])
  );
  const rainPairsX = [];
  const levelDeltaPairsY = [];
  for (let i = 1; i < combined.length; i += 1) {
    const rain = weatherByDate.get(combined[i].date);
    if (rain !== undefined) {
      rainPairsX.push(rain);
      levelDeltaPairsY.push(combined[i].value - combined[i - 1].value);
    }
  }
  const rainfallPearsonR = pearsonCorrelation(rainPairsX, levelDeltaPairsY);

  // Observed recharge indicator (strictly distinguished from modeled recharge)
  const observedRecharge =
    conditionAssessment.classification === "RECHARGE_RECOVERY" &&
    (weather.summary?.rainfall30dMm || 0) > 10
      ? "OBSERVED_POST_RAINFALL_RECOVERY"
      : conditionAssessment.classification === "RECHARGE_RECOVERY"
        ? "OBSERVED_RECOVERY_LOW_RAINFALL"
        : "NO_ACTIVE_RECHARGE_OBSERVED";

  // Water stress index based on current_level_m vs critical_threshold_m
  const depthM = Number(station.current_level_m);
  const critM = Number(station.critical_threshold_m || 18.0);
  const modM = Number(station.moderate_threshold_m || 14.0);
  const stressRatioPct = critM > 0 ? roundTo((depthM / critM) * 100, 1) : null;

  const dataSourceType = hasLiveReadings
    ? DATA_PROVENANCE_TYPES.LIVE_EXTERNAL
    : historicalCount > 0
      ? DATA_PROVENANCE_TYPES.HISTORICAL_DATASET
      : DATA_PROVENANCE_TYPES.UNAVAILABLE;

  return {
    generatedAt: new Date().toISOString(),
    station: {
      id: station.id,
      name: station.name,
      tehsil: station.tehsil,
      location: station.location,
      lat: Number(station.lat),
      lng: Number(station.lng),
      risk: station.risk,
      sensorStatus: station.sensor_status,
      lastMeasurement: station.last_measurement,
    },
    provenance: {
      dataSourceType,
      liveReadingsCount: liveCount,
      historicalReadingsCount: historicalCount,
      totalSeriesPoints: combined.length,
      seriesMeasurementConvention: seriesConvention,
      stationSummaryConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      persistedToGovernanceTables: false,
      persistenceNote:
        "Computed dynamically from live Supabase stations/station_readings + historical dataset. Durable snapshot persistence in public.analytics_results awaits foundation_migration.sql.",
    },
    metrics: {
      currentLevel: {
        value: depthM,
        unit: "m bgl",
        formula: "Latest reported station depth below ground level",
        window: "Latest measurement",
        dataSourceType,
        measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
        confidence: station.reliability_pct >= 90 ? "High" : "Moderate",
        limitations: "Positive magnitude depth_bgl_m stored in public.stations.",
      },
      historicalTrend: {
        slopePerDayM: roundTo(ols.slope, 5),
        annualizedRateMPerYear: annualizedSlope,
        rSquared: roundTo(ols.rSquared, 3),
        unit: "m/year",
        formula: "Ordinary Least Squares (OLS) linear regression on daily series * 365.25",
        window: combined.length >= 2 ? `${combined[0].date} to ${combined.at(-1).date}` : "Insufficient data",
        dataSourceType,
        measurementConvention: seriesConvention,
        confidence: combined.length >= 60 ? "High" : combined.length >= 15 ? "Moderate" : "Low",
        limitations:
          seriesConvention === MEASUREMENT_CONVENTIONS.SIGNED_RAW_TELEMETRY_M
            ? "Preserves raw signed telemetry without sign inversion; directional depletion requires verified convention."
            : "Linear fit does not model abrupt pumping regime shifts.",
      },
      seasonalComparison: {
        preMonsoonAvgM: avgBucket(seasonBuckets.preMonsoon),
        monsoonAvgM: avgBucket(seasonBuckets.monsoon),
        postMonsoonAvgM: avgBucket(seasonBuckets.postMonsoon),
        sampleCounts: {
          preMonsoon: seasonBuckets.preMonsoon.length,
          monsoon: seasonBuckets.monsoon.length,
          postMonsoon: seasonBuckets.postMonsoon.length,
        },
        unit: "m",
        formula: "Arithmetic mean grouped by Mar–May (Pre), Jun–Sep (Monsoon), Oct–Feb (Post)",
        dataSourceType,
        measurementConvention: seriesConvention,
        confidence:
          seasonBuckets.preMonsoon.length > 0 && seasonBuckets.monsoon.length > 0
            ? "High"
            : "Low",
        limitations: "Null season indicates no observations recorded in that calendar window.",
      },
      rainfallCorrelation: {
        pearsonR: rainfallPearsonR,
        overlappingDays: rainPairsX.length,
        rainfall7dMm: weather.summary?.rainfall7dMm ?? null,
        rainfall30dMm: weather.summary?.rainfall30dMm ?? null,
        precipitationTrend: weather.summary?.precipitationTrend ?? "UNAVAILABLE",
        formula: "Pearson correlation (r) between Open-Meteo daily rainfall (mm) and daily groundwater delta (m)",
        window: "Last 30 days overlap",
        dataSourceType: weather.provenance.dataSourceType,
        confidence: rainPairsX.length >= 14 ? "Moderate" : "Low / Unconfirmed",
        limitations:
          rainPairsX.length < 5
            ? "Insufficient overlapping live daily telemetry and rainfall dates (< 5 days); correlation not fabricated."
            : "Lagged aquifer recharge response may reduce same-day linear correlation.",
      },
      rechargeIndicator: {
        observedStatus: observedRecharge,
        modeledRechargeEstimateMcm: null,
        formula: "Observed indicator from sustained valid recovery + 30d rainfall context",
        limitations:
          "Modeled volumetric recharge (MCM) is intentionally omitted because site-specific aquifer specific yield (Sy) is unconfirmed.",
      },
      waterStress: {
        stressRatioPct,
        moderateThresholdM: modM,
        criticalThresholdM: critM,
        riskTier: station.risk,
        unit: "% of critical threshold",
        formula: "(current_level_m / critical_threshold_m) * 100",
        confidence: "High",
      },
    },
    sensorQuality: {
      qualityScorePct: sensorQc.qualityScorePct,
      counts: sensorQc.counts,
      bucketCounts: sensorQc.bucketCounts,
      flagCounts: sensorQc.flagCounts,
      cadenceSummary: sensorQc.cadenceSummary,
      staleness: sensorQc.staleness,
      iqrBounds: sensorQc.iqrBounds,
      detectedGapsCount: sensorQc.detectedGaps.length,
      detectedGaps: sensorQc.detectedGaps.slice(-15),
      driftDetected: sensorQc.driftDetected,
      driftMetrics: sensorQc.driftMetrics,
      baselineIntervalHours: sensorQc.baselineIntervalHours,
      processingMetadata: sensorQc.processingMetadata,
      processingTimeMs: sensorQc.processingTimeMs,
      buckets: {
        raw: (sensorQc.buckets?.raw || []).slice(-60),
        validated: (sensorQc.buckets?.validated || []).slice(-60),
        flagged: (sensorQc.buckets?.flagged || []).slice(-60),
        rejected: (sensorQc.buckets?.rejected || []).slice(-60),
      },
    },
    recentSeries: combined.slice(-90),
    conditionAssessment,
    meteorological: weather,
  };
}

/**
 * Computes district-wide anomaly & sensor quality summary across stations.
 */
export async function computeDistrictAnomalySummary(limit = 30) {
  const { data: stations, error } = await supabase
    .from("stations")
    .select("id, name, tehsil, risk, sensor_status, reliability_pct, current_level_m, last_measurement")
    .order("id")
    .limit(limit);

  if (error) throw new Error(error.message);

  const results = [];
  for (const st of stations || []) {
    const bundle = await loadStationSeries(st);
    const recent = bundle.combined.slice(-30).map((pt) => ({
      stationId: st.id,
      timestamp: pt.timestamp,
      value: pt.value,
    }));
    const cond = classifyGroundwaterCondition(recent, {
      stationId: st.id,
      measurementConvention: bundle.seriesConvention,
    });
    const totalCount = cond.qcSummary?.counts?.total || 0;
    const usableCount =
      (cond.qcSummary?.counts?.VALID || 0) + (cond.qcSummary?.counts?.UNCONFIRMED || 0);
    results.push({
      stationId: st.id,
      stationName: st.name,
      tehsil: st.tehsil,
      sensorStatus: st.sensor_status,
      measurementConvention: bundle.seriesConvention,
      classification: cond.classification,
      alertCategory: cond.alertCategory,
      faultType: cond.faultType,
      confidenceScore: cond.confidenceScore,
      qualityScorePct: totalCount > 0 ? roundTo((usableCount / totalCount) * 100, 1) : 0,
      qcCounts: cond.qcSummary.counts,
      flagCounts: cond.qcSummary.flagCounts || {},
      explanation: cond.explanation,
    });
  }

  const genuineDepletion = results.filter((r) => r.classification === "GENUINE_DEPLETION").length;
  const sensorFailure = results.filter((r) => r.classification === "SENSOR_FAILURE").length;
  const unconfirmed = results.filter((r) => r.classification === "UNCONFIRMED").length;
  const normalOrRecovery = results.filter((r) =>
    ["NORMAL_STABLE", "RECHARGE_RECOVERY"].includes(r.classification)
  ).length;

  return {
    generatedAt: new Date().toISOString(),
    analyzedStations: results.length,
    evaluatedCount: results.length,
    summaryCounts: {
      genuineDepletion,
      sensorFailure,
      unconfirmed,
      normalOrRecovery,
    },
    classificationCounts: {
      GENUINE_DEPLETION: genuineDepletion,
      SENSOR_FAILURE: sensorFailure,
      UNCONFIRMED: unconfirmed,
      NORMAL_OR_RECOVERY: normalOrRecovery,
    },
    stations: results,
  };
}

/**
 * Computes spatial risk aggregation by tehsil.
 */
export async function computeSpatialRiskAggregation() {
  const { data: stations, error } = await supabase
    .from("stations")
    .select("id, tehsil, risk, current_level_m, change_30d_m, lat, lng, sensor_status");

  if (error) throw new Error(error.message);

  const byTehsil = new Map();
  for (const s of stations || []) {
    const key = s.tehsil || "Unspecified";
    if (!byTehsil.has(key)) {
      byTehsil.set(key, {
        tehsil: key,
        stationCount: 0,
        critical: 0,
        moderate: 0,
        safe: 0,
        online: 0,
        depthSum: 0,
        latSum: 0,
        lngSum: 0,
      });
    }
    const b = byTehsil.get(key);
    b.stationCount += 1;
    b.depthSum += Number(s.current_level_m || 0);
    b.latSum += Number(s.lat || 0);
    b.lngSum += Number(s.lng || 0);
    if (s.risk === "critical") b.critical += 1;
    else if (s.risk === "moderate") b.moderate += 1;
    else b.safe += 1;
    if (s.sensor_status === "online") b.online += 1;
  }

  const tehsils = [...byTehsil.values()]
    .map((b) => ({
      tehsil: b.tehsil,
      stationCount: b.stationCount,
      criticalCount: b.critical,
      moderateCount: b.moderate,
      safeCount: b.safe,
      onlinePct: b.stationCount ? roundTo((b.online / b.stationCount) * 100, 1) : 0,
      avgDepthM: b.stationCount ? roundTo(b.depthSum / b.stationCount, 2) : 0,
      centroid: {
        lat: b.stationCount ? roundTo(b.latSum / b.stationCount, 4) : null,
        lng: b.stationCount ? roundTo(b.lngSum / b.stationCount, 4) : null,
      },
      spatialStressTier:
        b.critical >= 2 || (b.stationCount > 0 && b.critical / b.stationCount >= 0.3)
          ? "CRITICAL"
          : b.moderate > 0 || b.critical > 0
            ? "MODERATE"
            : "SAFE",
    }))
    .sort((a, b) => b.criticalCount - a.criticalCount || b.avgDepthM - a.avgDepthM);

  return {
    generatedAt: new Date().toISOString(),
    provenance: {
      dataSourceType: DATA_PROVENANCE_TYPES.LIVE_EXTERNAL,
      source: "supabase:public.stations",
      measurementConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
    },
    totalTehsils: tehsils.length,
    tehsils,
  };
}

/**
 * Returns live health and availability of all JALRAKSHAK data sources.
 */
export async function getDataSourcesHealth() {
  const [supabaseHealth, ingestionStatus, openMeteo] = await Promise.all([
    checkSupabaseHealth(),
    getIngestionStatus(),
    fetchMeteorologicalContext({ pastDays: 7, forecastDays: 1 }),
  ]);

  const processedDatasetAvailable = fs.existsSync(PROCESSED_TIMESERIES_PATH);

  // Check if foundation governance tables exist
  const { error: govTableErr } = supabase
    ? await supabase.from("field_reports").select("id").limit(1)
    : { error: { message: "Supabase not configured" } };

  return {
    checkedAt: new Date().toISOString(),
    freshnessDefinitions: {
      FRESH: "<= 48 hours since latest observation",
      DELAYED: "49 to 168 hours since latest observation",
      STALE: "> 168 hours since latest observation",
      UNKNOWN: "Timestamp missing or unparseable",
      UNAVAILABLE: "Source offline or unreachable",
    },
    sources: {
      supabaseCore: {
        name: "Supabase DWLR Core Database",
        online: supabaseHealth.online,
        status: supabaseHealth.online ? "CONNECTED" : "UNAVAILABLE",
        dataSourceType: DATA_PROVENANCE_TYPES.LIVE_EXTERNAL,
        details: supabaseHealth.message,
        totalStations: ingestionStatus.totalStations,
        totalReadings: ingestionStatus.totalReadings,
        latestReadingUtc: ingestionStatus.latestReadingUtc,
        lastIngestionUtc: ingestionStatus.recentRuns?.[0]?.completedAt || null,
        freshnessHours: ingestionStatus.freshnessHours,
        freshnessStatus: supabaseHealth.online ? ingestionStatus.freshnessStatus : "UNAVAILABLE",
        expectedUpdateIntervalHours: 24,
        refreshMode: "ON_DEMAND_AND_SYNC_ENDPOINT",
      },
      governanceTablesMigration: {
        name: "Governance Foundation Tables (DDL)",
        ready: !govTableErr,
        status: !govTableErr ? "MIGRATED" : "MIGRATION_PENDING",
        note: !govTableErr
          ? "All 7 governance tables ready."
          : "foundation_migration.sql awaiting authorized Supabase DDL execution; analytics & QC computed dynamically.",
      },
      openMeteoWeather: {
        name: "Open-Meteo Meteorological API",
        online: openMeteo.available,
        status: openMeteo.available ? "CONNECTED" : "UNAVAILABLE",
        dataSourceType: openMeteo.provenance.dataSourceType,
        source: openMeteo.provenance.source,
        retrievedAt: openMeteo.provenance.retrievedAt,
        freshnessStatus: openMeteo.available ? "FRESH" : "UNAVAILABLE",
        cacheStatus: openMeteo.cacheStatus,
        expectedUpdateIntervalHours: 24,
        rainfall7dMm: openMeteo.summary?.rainfall7dMm ?? null,
        error: openMeteo.provenance.error || null,
      },
      historicalNagpurDataset: {
        name: "Processed Nagpur Historical DWLR Archive",
        online: processedDatasetAvailable,
        status: processedDatasetAvailable ? "AVAILABLE" : "UNAVAILABLE",
        dataSourceType: DATA_PROVENANCE_TYPES.HISTORICAL_DATASET,
        freshnessStatus: processedDatasetAvailable ? "HISTORICAL_ARCHIVE" : "UNAVAILABLE",
        path: "analytics/data-analytics/data/processed/historical-daily-timeseries.json",
      },
    },
  };
}

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { supabase } from "../config/supabase.js";
import {
  DATA_PROVENANCE_TYPES,
  MEASUREMENT_CONVENTIONS,
} from "../config/rbac.js";
import {
  QC_STATUS,
  runSensorQualityControl,
} from "../../../analytics/data-analytics/src/index.js";
import { getStationMultiModelForecast } from "./crisisDecisionDatabaseService.js";
import { listVerifiedExtractionAssessments } from "./rechargeExtractionService.js";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ML_SERVICE_DIR = path.resolve(CURRENT_DIR, "../../../analytics/ml-service");
const FORECAST_SCRIPT = path.resolve(ML_SERVICE_DIR, "forecast_engine.py");
const PROCESSED_TIMESERIES_PATH = path.resolve(
  CURRENT_DIR,
  "../../../analytics/data-analytics/data/processed/historical-daily-timeseries.json"
);

const ML_CACHE_TTL_MS = 10 * 60 * 1000;
const mlResultCache = new Map();
let cachedMlStatus = null;
let processedCache = null;

function resolvePythonBinary() {
  const candidates = [
    process.env.JALRAKSHAK_PYTHON_BIN,
    path.resolve(ML_SERVICE_DIR, ".venv/Scripts/python.exe"),
    path.resolve(ML_SERVICE_DIR, ".venv/bin/python"),
    "python",
    "python3",
  ].filter(Boolean);

  for (const bin of candidates) {
    if (bin === "python" || bin === "python3") return bin;
    if (fs.existsSync(bin)) return bin;
  }
  return "python";
}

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

function execPythonEngine(payload, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const pyBin = resolvePythonBinary();
    const child = spawn(pyBin, [FORECAST_SCRIPT], {
      cwd: ML_SERVICE_DIR,
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`Python ML engine timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`Python ML engine exited with code ${code}: ${stderr.slice(0, 400)}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (err) {
        reject(new Error(`Invalid JSON from Python ML engine: ${err.message}`));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

async function loadQcApprovedDailySeries(stationRow) {
  const { data: liveReadings } = await supabase
    .from("station_readings")
    .select("measured_at, level_m")
    .eq("station_id", stationRow.id)
    .order("measured_at", { ascending: true });

  const processedMap = getProcessedHistoricalMap();
  const processed = processedMap.get(String(stationRow.name || "").trim().toLowerCase());

  const rawObs = [];
  for (const d of processed?.dailySeries || []) {
    if (!Number.isFinite(Number(d.avgMeter))) continue;
    rawObs.push({
      stationId: stationRow.id,
      timestamp: `${d.date}T00:00:00.000Z`,
      value: Number(d.avgMeter),
    });
  }
  for (const r of liveReadings || []) {
    if (!Number.isFinite(Number(r.level_m))) continue;
    rawObs.push({
      stationId: stationRow.id,
      timestamp: new Date(r.measured_at).toISOString(),
      value: Number(r.level_m),
    });
  }

  const hasNeg = rawObs.some((o) => o.value < 0);
  const convention = hasNeg
    ? MEASUREMENT_CONVENTIONS.SIGNED_RAW_TELEMETRY_M
    : stationRow.measurement_convention || MEASUREMENT_CONVENTIONS.DEPTH_BGL_M;

  // Strictly run Smart QC BEFORE passing data to ML models (prevents corrupted data leakage)
  const qc = runSensorQualityControl(rawObs, {
    stationId: stationRow.id,
    measurementConvention: convention,
  });

  const byDate = new Map();
  for (const o of qc.observations) {
    if (
      (o.status === QC_STATUS.VALID || o.status === QC_STATUS.UNCONFIRMED) &&
      o.timestampUtc &&
      o.numericValue !== null
    ) {
      const dateKey = o.timestampUtc.slice(0, 10);
      if (!byDate.has(dateKey)) byDate.set(dateKey, []);
      byDate.get(dateKey).push(o.numericValue);
    }
  }

  const dailySeries = [...byDate.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, vals]) => ({
      date,
      value: Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(4)),
    }));

  return {
    dailySeries,
    qcSummary: {
      totalRaw: qc.counts.total,
      validatedDays: dailySeries.length,
      flaggedCount: qc.bucketCounts.flagged,
      rejectedCount: qc.bucketCounts.rejected,
      qualityScorePct: qc.qualityScorePct,
    },
    convention,
    dataSourceType:
      (liveReadings || []).length > 0
        ? DATA_PROVENANCE_TYPES.LIVE_EXTERNAL
        : processed?.dailySeries?.length
          ? DATA_PROVENANCE_TYPES.HISTORICAL_DATASET
          : DATA_PROVENANCE_TYPES.UNAVAILABLE,
  };
}

export async function getPythonMlStatus() {
  if (cachedMlStatus?.available) {
    return cachedMlStatus;
  }
  const pyBin = resolvePythonBinary();
  const scriptExists = fs.existsSync(FORECAST_SCRIPT);
  if (!scriptExists) {
    return {
      available: false,
      pythonBinary: pyBin,
      scriptExists: false,
      models: [],
    };
  }
  try {
    const probe = await execPythonEngine({
      stationId: "PROBE",
      horizonDays: 7,
      series: [],
    });
    cachedMlStatus = {
      available: true,
      pythonBinary: pyBin,
      scriptExists: true,
      modelVersion: probe.modelVersion || "4.0.0-python-ml",
      supportedModels: ["RANDOM_FOREST", "XGBOOST", "LSTM", "HYBRID_SEQUENCE"],
      supportedHorizons: [7, 30, 180],
      anomalyDetector: "IsolationForest + Rolling MAD",
    };
    return cachedMlStatus;
  } catch (err) {
    return {
      available: false,
      pythonBinary: pyBin,
      scriptExists: true,
      error: err.message,
      supportedModels: [],
    };
  }
}

/**
 * Runs genuine Python ML multi-horizon forecasting (Random Forest, XGBoost, LSTM, Hybrid Sequence)
 * combined with existing JS statistical baselines for full transparent comparison.
 */
export async function runStationPythonMlForecast(
  stationId,
  { horizonDays = 30, forceRefresh = false } = {}
) {
  const safeHorizon = [7, 30, 90, 180].includes(Number(horizonDays))
    ? Number(horizonDays)
    : 30;
  const cacheKey = `${stationId}|${safeHorizon}`;
  const cached = mlResultCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.cachedAtMs < ML_CACHE_TTL_MS) {
    return { ...cached.payload, cacheStatus: "HIT" };
  }

  const { data: station, error } = await supabase
    .from("stations")
    .select("*")
    .eq("id", stationId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!station) return null;

  const [seriesBundle, statCompare, extractionBundle] = await Promise.all([
    loadQcApprovedDailySeries(station),
    getStationMultiModelForecast(stationId, { horizonDays: safeHorizon }).catch(() => null),
    listVerifiedExtractionAssessments().catch(() => ({ records: [] })),
  ]);

  let mlResult = null;
  let mlError = null;
  try {
    mlResult = await execPythonEngine({
      stationId: station.id,
      horizonDays: safeHorizon,
      series: seriesBundle.dailySeries,
    });
  } catch (err) {
    mlError = err.message;
  }

  // Combine Python ML models + JS Statistical baselines honestly
  const statModels = (statCompare?.forecast?.backtest?.models || []).map((m, idx) => ({
    modelName: m.modelName || m.model || `STATISTICAL_MODEL_${idx + 1}`,
    tier: "STATISTICAL_BASELINE",
    engine: "Node.js Statistical Time-Series Engine",
    mae: m.mae,
    rmse: m.rmse,
    mapePct: m.mapePct,
    rSquared: null,
    directionalAccuracyPct: m.directionalAccuracyPct,
    evaluatedPoints: m.evaluatedPoints,
  }));

  const pythonModels = mlResult?.modelComparison || [];
  const combinedLeaderboard = [...pythonModels, ...statModels].sort(
    (a, b) => (a.rmse ?? 1e9) - (b.rmse ?? 1e9)
  );

  const tehsilExtractionCount = (extractionBundle.records || []).filter(
    (r) => String(r.tehsil || "").trim().toLowerCase() === String(station.tehsil || "").trim().toLowerCase()
  ).length;

  const payload = {
    generatedAt: new Date().toISOString(),
    station: {
      id: station.id,
      name: station.name,
      tehsil: station.tehsil,
      risk: station.risk,
      currentLevelM: Number(station.current_level_m),
    },
    horizonDays: safeHorizon,
    provenance: {
      dataSourceType: seriesBundle.dataSourceType,
      measurementConvention: seriesBundle.convention,
      qcGateApplied: true,
      qcSummary: seriesBundle.qcSummary,
    },
    mlEngineAvailable: Boolean(mlResult && !mlError),
    mlEngineError: mlError,
    mlForecast: mlResult,
    statisticalForecast: statCompare?.forecast || null,
    combinedModelComparison: combinedLeaderboard,
    extractionStageForecast: {
      available: false,
      verifiedRecordsFoundForTehsil: tehsilExtractionCount,
      reason:
        "Extraction stage forecasting requires multi-year verified GEC-2015 extraction time series (>= 5 annual assessments). Current verified records are insufficient; JALRAKSHAK never fabricates extraction forecasts.",
    },
  };

  if (payload.mlEngineAvailable) {
    mlResultCache.set(cacheKey, { cachedAtMs: Date.now(), payload });
  }
  return { ...payload, cacheStatus: "FRESH" };
}

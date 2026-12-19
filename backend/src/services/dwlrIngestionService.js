import {
  DATA_PROVENANCE_TYPES,
  MEASUREMENT_CONVENTIONS,
} from "../config/rbac.js";
import { hasServiceRoleKey, supabase } from "../config/supabase.js";
import { syncLiveIndiaWrisToSupabase } from "./indiaWrisService.js";
import {
  runSensorQualityControl,
  classifyGroundwaterCondition,
  QC_STATUS,
} from "../../../analytics/data-analytics/src/index.js";

/**
 * In-memory telemetry ingestion registry (explicitly labelled non-durable until
 * foundation_migration.sql is applied for governance QC/audit tables).
 */
const ingestionHistory = [];
const MAX_HISTORY = 30;

function recordIngestionRun(run) {
  ingestionHistory.unshift(run);
  if (ingestionHistory.length > MAX_HISTORY) {
    ingestionHistory.length = MAX_HISTORY;
  }
}

/**
 * Parses a simple CSV string (stationId,timestamp,value) into observation objects.
 */
export function parseBatchCsv(csvText) {
  const lines = String(csvText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const idxStation = headers.findIndex((h) => ["stationid", "station_id", "station"].includes(h));
  const idxTime = headers.findIndex((h) => ["timestamp", "measured_at", "measuredat", "date", "time"].includes(h));
  const idxVal = headers.findIndex((h) => ["value", "level_m", "levelm", "level", "meter"].includes(h));
  const idxDischarge = headers.findIndex((h) => ["discharge", "discharge_lps", "dischargelps", "flow_lps"].includes(h));

  if (idxStation < 0 || idxTime < 0 || idxVal < 0) {
    throw new Error("CSV must include stationId, timestamp, and value columns.");
  }

  return lines.slice(1).map((line) => {
    const cols = line.split(",").map((c) => c.trim());
    return {
      stationId: cols[idxStation] || "",
      timestamp: cols[idxTime] || "",
      value: cols[idxVal] ?? "",
      dischargeLps: idxDischarge >= 0 && cols[idxDischarge] !== "" ? cols[idxDischarge] : null,
    };
  });
}

/**
 * Runs a live external India-WRIS ingestion and tracks status/errors honestly.
 */
export async function runExternalIndiaWrisIngestion({ days = 45 } = {}) {
  const startedAt = new Date().toISOString();
  try {
    const result = await syncLiveIndiaWrisToSupabase({ days });
    const run = {
      runId: `ING-WRIS-${Date.now().toString().slice(-6)}`,
      source: "India-WRIS Ground Water Level API",
      dataSourceType: DATA_PROVENANCE_TYPES.LIVE_EXTERNAL,
      status: "SUCCESS",
      startedAt,
      completedAt: new Date().toISOString(),
      ...result,
      persistedToDatabase: true,
      persistenceTarget: "supabase:public.stations + public.station_readings",
    };
    recordIngestionRun(run);
    return run;
  } catch (err) {
    const run = {
      runId: `ING-WRIS-${Date.now().toString().slice(-6)}`,
      source: "India-WRIS Ground Water Level API",
      dataSourceType: DATA_PROVENANCE_TYPES.UNAVAILABLE,
      status: "FAILED",
      startedAt,
      completedAt: new Date().toISOString(),
      error: err.message,
      persistedToDatabase: false,
    };
    recordIngestionRun(run);
    throw err;
  }
}

/**
 * Unified validated batch ingestion for CSV/JSON uploads or explicitly-labelled
 * historical/simulated demonstration replays.
 *
 * - Validates station identifiers against public.stations (if persist=true)
 * - Normalizes timestamps to UTC
 * - Detects duplicates & runs full Sensor QC + Depletion Discrimination
 * - Preserves raw records separately from validated output
 * - Never writes simulated demo records into live public.station_readings unless explicitly requested
 */
export async function ingestBatchObservations({
  observations = [],
  sourceType = DATA_PROVENANCE_TYPES.UPLOADED_DATASET,
  sourceName = "Uploaded DWLR Batch",
  measurementConvention = MEASUREMENT_CONVENTIONS.UNCONFIRMED,
  persistValidToSupabase = false,
} = {}) {
  const startedAt = new Date().toISOString();
  const allowedSourceTypes = new Set(Object.values(DATA_PROVENANCE_TYPES));
  const safeSourceType = allowedSourceTypes.has(sourceType)
    ? sourceType
    : DATA_PROVENANCE_TYPES.UPLOADED_DATASET;

  // Never silently label simulated demo as live external data
  const shouldPersist =
    Boolean(persistValidToSupabase) &&
    safeSourceType !== DATA_PROVENANCE_TYPES.SIMULATED_DEMO &&
    Boolean(supabase && hasServiceRoleKey);

  // Group observations by stationId
  const byStation = new Map();
  for (const obs of observations) {
    const sid = String(obs.stationId || obs.station_id || "").trim() || "UNKNOWN";
    if (!byStation.has(sid)) byStation.set(sid, []);
    byStation.get(sid).push(obs);
  }

  let validStationIds = null;
  if (shouldPersist) {
    const { data: stRows } = await supabase.from("stations").select("id");
    validStationIds = new Set((stRows || []).map((s) => s.id));
  }

  const stationReports = [];
  const rowsToUpsert = [];
  const qcFlagRowsToInsert = [];
  const unknownStations = [];
  let totalAccepted = 0;
  let totalDuplicates = 0;
  let totalInvalid = 0;
  let totalSuspect = 0;

  for (const [stationId, rawList] of byStation.entries()) {
    const qc = runSensorQualityControl(rawList, {
      stationId,
      measurementConvention,
    });
    const condition = classifyGroundwaterCondition(rawList, {
      stationId,
      measurementConvention,
    });

    totalDuplicates += qc.flagCounts.DUPLICATE_TIMESTAMP || 0;
    totalInvalid += (qc.counts.INVALID || 0) + (qc.counts.MISSING || 0);
    totalSuspect += qc.counts.SUSPECT || 0;

    const usableObs = qc.observations.filter(
      (o) =>
        (o.status === QC_STATUS.VALID || o.status === QC_STATUS.UNCONFIRMED) &&
        o.timestampUtc &&
        o.numericValue !== null
    );
    totalAccepted += usableObs.length;

    if (shouldPersist) {
      if (validStationIds && !validStationIds.has(stationId)) {
        unknownStations.push(stationId);
      } else {
        for (const o of usableObs) {
          rowsToUpsert.push({
            station_id: stationId,
            measured_at: o.timestampUtc,
            level_m: Number(o.numericValue.toFixed(2)),
          });
        }
        // Collect QC flags for flagged/rejected records for durable persistence in data_quality_flags
        for (const o of qc.observations) {
          if (o.status === QC_STATUS.SUSPECT || o.status === QC_STATUS.INVALID || o.status === QC_STATUS.MISSING) {
            qcFlagRowsToInsert.push({
              station_id: stationId,
              reading_at: o.timestampUtc || new Date().toISOString(),
              flag_type: (o.flags && o.flags[0]) || o.status,
              severity: o.status === QC_STATUS.INVALID ? "critical" : "warning",
              details: `Status=${o.status}; Flags=[${(o.flags || []).join(",")}]; RawValue=${o.rawValue ?? "null"}`,
              data_source_type: safeSourceType,
              resolved: false,
            });
          }
        }
      }
    }

    stationReports.push({
      stationId,
      rawCount: rawList.length,
      counts: qc.counts,
      bucketCounts: qc.bucketCounts,
      cadenceSummary: qc.cadenceSummary,
      staleness: qc.staleness,
      flagCounts: qc.flagCounts,
      qualityScorePct: qc.qualityScorePct,
      processingMetadata: qc.processingMetadata,
      condition,
    });
  }

  let persistedRows = 0;
  let qcFlagsPersisted = 0;
  let persistenceStatus = "IN_MEMORY_VALIDATED_ONLY";
  let persistenceError = null;

  if (shouldPersist && rowsToUpsert.length > 0) {
    // Deduplicate batch by (station_id, measured_at) before upsert
    const dedupMap = new Map();
    for (const row of rowsToUpsert) {
      dedupMap.set(`${row.station_id}|${row.measured_at}`, row);
    }
    const uniqueRows = [...dedupMap.values()];

    const { error } = await supabase
      .from("station_readings")
      .upsert(uniqueRows, { onConflict: "station_id,measured_at", ignoreDuplicates: false });

    if (error) {
      persistenceError = error.message;
      persistenceStatus = "PERSISTENCE_FAILED";
    } else {
      persistedRows = uniqueRows.length;
      persistenceStatus = "PERSISTED_TO_SUPABASE_STATION_READINGS";
    }
  } else if (safeSourceType === DATA_PROVENANCE_TYPES.SIMULATED_DEMO) {
    persistenceStatus = "SIMULATED_DEMO_NOT_PERSISTED_TO_LIVE_DB";
  }

  if (shouldPersist && qcFlagRowsToInsert.length > 0) {
    const { error: flagErr } = await supabase
      .from("data_quality_flags")
      .insert(qcFlagRowsToInsert.slice(0, 200));
    if (!flagErr) {
      qcFlagsPersisted = Math.min(qcFlagRowsToInsert.length, 200);
    }
  }

  const run = {
    runId: `ING-BATCH-${Date.now().toString().slice(-6)}`,
    source: sourceName,
    dataSourceType: safeSourceType,
    measurementConvention,
    status: persistenceError ? "PARTIAL" : "SUCCESS",
    startedAt,
    completedAt: new Date().toISOString(),
    totalRowsReceived: observations.length,
    totalAccepted,
    totalDuplicates,
    totalSuspect,
    totalInvalid,
    persistedRows,
    qcFlagsPersisted,
    persistenceStatus,
    persistenceError,
    unknownStations,
    qcFlagsPersistenceNote:
      qcFlagsPersisted > 0
        ? `Persisted ${qcFlagsPersisted} QC flags to public.data_quality_flags.`
        : "QC flags and condition classifications computed; no new QC flags persisted in this run.",
    stationReports,
  };

  recordIngestionRun(run);
  return run;
}

/**
 * Returns live ingestion status, latest Supabase station_readings freshness,
 * and recent ingestion runs.
 */
export async function getIngestionStatus() {
  let latestReadingUtc = null;
  let totalStations = 0;
  let totalReadings = 0;
  let supabaseOnline = false;

  if (supabase) {
    const [stRes, rdCountRes, latestRes] = await Promise.all([
      supabase.from("stations").select("id", { count: "exact", head: true }),
      supabase.from("station_readings").select("id", { count: "exact", head: true }),
      supabase
        .from("station_readings")
        .select("measured_at")
        .order("measured_at", { ascending: false })
        .limit(1),
    ]);

    if (!stRes.error) {
      supabaseOnline = true;
      totalStations = stRes.count ?? 0;
    }
    if (!rdCountRes.error) {
      totalReadings = rdCountRes.count ?? 0;
    }
    if (!latestRes.error && latestRes.data?.[0]?.measured_at) {
      latestReadingUtc = latestRes.data[0].measured_at;
    }
  }

  const freshnessHours = latestReadingUtc
    ? Math.round((Date.now() - Date.parse(latestReadingUtc)) / (3600 * 1000))
    : null;

  return {
    checkedAt: new Date().toISOString(),
    supabaseOnline,
    totalStations,
    totalReadings,
    latestReadingUtc,
    freshnessHours,
    freshnessStatus:
      freshnessHours === null
        ? "UNAVAILABLE"
        : freshnessHours <= 48
          ? "FRESH"
          : freshnessHours <= 168
            ? "DELAYED"
            : "STALE",
    recentRuns: ingestionHistory.slice(0, 10),
  };
}

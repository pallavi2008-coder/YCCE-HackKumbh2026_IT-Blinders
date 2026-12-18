import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  analyzeLoadedDataset,
  buildOverviewDashboardPayload,
  buildStationDashboardPayload,
} from "../../../analytics/data-analytics/src/index.js";
import { hasServiceRoleKey, supabase } from "../config/supabase.js";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROCESSED_TIMESERIES_PATH = path.resolve(
  CURRENT_DIR,
  "../../../analytics/data-analytics/data/processed/historical-daily-timeseries.json"
);

let cachedResult = null;

function toDdmmyyyyHhMm(isoDateStr) {
  const [yyyy, mm, dd] = String(isoDateStr).slice(0, 10).split("-");
  return `${dd}-${mm}-${yyyy} 00:00`;
}

function buildDatasetFromSupabase(stations, readings) {
  const readingsByStationId = new Map();
  for (const r of readings) {
    if (!readingsByStationId.has(r.station_id)) {
      readingsByStationId.set(r.station_id, []);
    }
    readingsByStationId.get(r.station_id).push(r);
  }

  let totalRows = 0;
  const stationEntries = stations
    .filter((s) => readingsByStationId.has(s.id))
    .map((s) => {
      const stationReadings = readingsByStationId.get(s.id).map((r) => {
        const val = Number(r.level_m);
        totalRows += 1;
        return {
          station: s.name,
          latitude: Number(s.lat),
          longitude: Number(s.lng),
          rlMsl: null,
          rawTimestamp: toDdmmyyyyHhMm(r.measured_at),
          rawTelemetryStr: String(r.level_m),
          rawTelemetryMeter: Number.isFinite(val) ? val : null,
        };
      });

      return {
        station: s.name,
        agency: "Supabase DWLR",
        state: "Maharashtra",
        district: "Nagpur",
        tehsil: s.tehsil || "-",
        river: "-",
        basin: s.zone || "-",
        latitude: Number(s.lat),
        longitude: Number(s.lng),
        rlMsl: null,
        readings: stationReadings,
      };
    });

  return {
    sourceFile: "supabase:public.station_readings",
    totalRows,
    malformedRows: 0,
    stationCount: stationEntries.length,
    stations: stationEntries,
  };
}

function buildDatasetFromProcessedJson() {
  const raw = fs.readFileSync(PROCESSED_TIMESERIES_PATH, "utf8");
  const json = JSON.parse(raw);
  let totalRows = 0;

  const stationEntries = (json.stations || []).map((st) => {
    const meta = st.sourceMetadata || {};
    const readings = (st.dailySeries || []).map((d) => {
      totalRows += 1;
      return {
        station: st.station,
        latitude: meta.latitude ?? null,
        longitude: meta.longitude ?? null,
        rlMsl: meta.rlMsl ?? null,
        rawTimestamp: toDdmmyyyyHhMm(d.date),
        rawTelemetryStr: String(d.avgMeter),
        rawTelemetryMeter: Number(d.avgMeter),
      };
    });

    return {
      station: st.station,
      agency: meta.agency || "Maharashtra GW",
      state: meta.state || "Maharashtra",
      district: meta.district || "Nagpur",
      tehsil: meta.tehsil || "-",
      river: meta.river || "-",
      basin: meta.basin || "-",
      latitude: meta.latitude ?? null,
      longitude: meta.longitude ?? null,
      rlMsl: meta.rlMsl ?? null,
      readings,
    };
  });

  return {
    sourceFile: PROCESSED_TIMESERIES_PATH,
    totalRows,
    malformedRows: 0,
    stationCount: stationEntries.length,
    stations: stationEntries,
  };
}

function mapRiskLevelToDb(riskLevel) {
  const normalized = String(riskLevel || "").toLowerCase();
  if (normalized === "critical" || normalized === "high") return "critical";
  if (normalized === "moderate") return "moderate";
  return "safe";
}

function mapTrendToDb(trendDirection) {
  const t = String(trendDirection || "").toLowerCase();
  if (t.includes("declin") || t.includes("fall")) return "declining";
  if (t.includes("ris") || t.includes("improv")) return "improving";
  return "stable";
}

/**
 * Runs the analytics model using Supabase `station_readings` if populated,
 * falling back to the processed Nagpur dataset if `station_readings` is empty.
 */
export async function getAnalyticsPipelineResult(forceRefresh = false) {
  if (cachedResult && !forceRefresh) {
    return cachedResult;
  }

  let dataSource = "processed-json";
  let loadedDataset = null;

  if (supabase) {
    const [stationsRes, readingsRes] = await Promise.all([
      supabase.from("stations").select("*"),
      supabase.from("station_readings").select("*").order("measured_at", { ascending: true }),
    ]);

    if (
      !stationsRes.error &&
      !readingsRes.error &&
      Array.isArray(stationsRes.data) &&
      Array.isArray(readingsRes.data) &&
      readingsRes.data.length > 0
    ) {
      loadedDataset = buildDatasetFromSupabase(stationsRes.data, readingsRes.data);
      dataSource = "supabase";
    }
  }

  if (!loadedDataset) {
    loadedDataset = buildDatasetFromProcessedJson();
  }

  const pipeline = analyzeLoadedDataset(loadedDataset);
  cachedResult = { dataSource, pipeline };
  return cachedResult;
}

export async function getAnalyticsOverview(topN = 15) {
  const { dataSource, pipeline } = await getAnalyticsPipelineResult();
  return {
    dataSource,
    payload: buildOverviewDashboardPayload(pipeline, { topN }),
  };
}

export async function getAnalyticsStations({ riskLevel, search } = {}) {
  const { dataSource, pipeline } = await getAnalyticsPipelineResult();
  let list = pipeline.districtRisk.stations;

  if (riskLevel) {
    const target = String(riskLevel).trim().toLowerCase();
    list = list.filter((s) => s.riskLevel.toLowerCase() === target);
  }
  if (search) {
    const q = String(search).trim().toLowerCase();
    list = list.filter(
      (s) =>
        s.station.toLowerCase().includes(q) ||
        String(s.tehsil || "").toLowerCase().includes(q)
    );
  }

  return { dataSource, count: list.length, stations: list };
}

export async function getAnalyticsStationDetail(stationName) {
  const { dataSource, pipeline } = await getAnalyticsPipelineResult();
  const bundle = pipeline.bundleByStation.get(String(stationName).trim().toLowerCase());
  if (!bundle) return null;
  return {
    dataSource,
    payload: buildStationDashboardPayload(bundle),
  };
}

/**
 * Syncs analyzed stations and alerts from the analytics model into Supabase.
 * Requires SUPABASE_SERVICE_ROLE_KEY in backend/.env.
 */
export async function syncAnalyticsToSupabase() {
  if (!supabase) {
    throw new Error("Supabase client is not configured in backend/.env.");
  }
  if (!hasServiceRoleKey) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is required in backend/.env to write analytics results to Supabase."
    );
  }

  const loadedDataset = buildDatasetFromProcessedJson();
  const pipeline = analyzeLoadedDataset(loadedDataset);

  const stationRows = pipeline.stationBundles.map((b, idx) => {
    const a = b.analytics;
    const r = b.risk;
    const latest = a.latestReading || {};
    const stationId = `DWLR-NGP-${String(idx + 1).padStart(2, "0")}`;

    return {
      id: stationId,
      name: a.station,
      location: `${a.tehsil !== "-" ? a.tehsil : "Nagpur"}, Maharashtra`,
      tehsil: a.tehsil && a.tehsil !== "-" ? a.tehsil : "Nagpur",
      zone: a.basin && a.basin !== "-" ? a.basin : "Nagpur District",
      lat: a.latitude ?? 21.1458,
      lng: a.longitude ?? 79.0882,
      aquifer_type: "Nagpur DWLR Network",
      well_depth_m: 45.0,
      moderate_threshold_m: 14.0,
      critical_threshold_m: 18.0,
      current_level_m: Math.abs(Number(latest.meter ?? 0)),
      change_7d_m: Number(a.slopePerDay ? (a.slopePerDay * 7).toFixed(2) : 0),
      change_30d_m: Number(a.slopePerDay ? (a.slopePerDay * 30).toFixed(2) : 0),
      change_90d_m: Number(a.slopePerDay ? (a.slopePerDay * 90).toFixed(2) : 0),
      risk: mapRiskLevelToDb(r?.riskLevel),
      trend: mapTrendToDb(a.trendDirection),
      sensor_status: "online",
      reliability_pct: Math.round(a.validPct ?? 95),
      last_measurement: latest.date
        ? new Date(latest.date).toISOString()
        : new Date().toISOString(),
      fluctuation_index: Number(a.volatilityStdDev ?? 0),
      active_alert_id: b.alerts?.[0]?.id || null,
    };
  });

  const { error: stationsError } = await supabase
    .from("stations")
    .upsert(stationRows, { onConflict: "id" });

  if (stationsError) {
    throw new Error(`Failed to upsert stations: ${stationsError.message}`);
  }

  cachedResult = null;
  return {
    syncedStations: stationRows.length,
  };
}

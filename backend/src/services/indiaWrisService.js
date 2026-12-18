import { hasServiceRoleKey, supabase } from "../config/supabase.js";

const INDIA_WRIS_URL =
  "https://indiawris.gov.in/Dataset/Ground%20Water%20Level";

function formatDateYmd(date) {
  return date.toISOString().slice(0, 10);
}

function classifyRisk(depthM, moderateThreshold = 14.0, criticalThreshold = 18.0) {
  if (depthM >= criticalThreshold) return "critical";
  if (depthM >= moderateThreshold) return "moderate";
  return "safe";
}

function classifyTrend(change7dM) {
  if (change7dM > 0.25) return "declining";
  if (change7dM < -0.25) return "improving";
  return "stable";
}

/**
 * Fetches recent telemetric groundwater readings from the India-WRIS POST API
 * for Nagpur District (CGWB) and upserts the latest per-station state into Supabase.
 */
export async function syncLiveIndiaWrisToSupabase({ days = 45, maxPages = 3 } = {}) {
  if (!supabase) {
    throw new Error("Supabase client is not configured in backend/.env.");
  }
  if (!hasServiceRoleKey) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is required in backend/.env to write live India-WRIS data."
    );
  }

  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000);
  const startStr = formatDateYmd(startDate);
  const endStr = formatDateYmd(endDate);

  const allRecords = [];
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({
      stateName: "Maharashtra",
      districtName: "Nagpur",
      agencyName: "CGWB",
      startdate: startStr,
      enddate: endStr,
      download: "false",
      page: String(page),
      size: "1000",
    });

    const response = await fetch(`${INDIA_WRIS_URL}?${params.toString()}`, {
      method: "POST",
    });

    if (!response.ok) {
      throw new Error(`India-WRIS API returned HTTP ${response.status}`);
    }

    const json = await response.json();
    const batch = Array.isArray(json?.data) ? json.data : [];
    allRecords.push(...batch);
    if (batch.length < 1000) break;
  }

  if (allRecords.length === 0) {
    return { fetchedRecords: 0, syncedStations: 0, startDate: startStr, endDate: endStr };
  }

  const byStation = new Map();
  for (const row of allRecords) {
    const code = row.stationCode || row.stationName;
    if (!code || !Number.isFinite(Number(row.dataValue)) || !row.dataTime) continue;
    if (!byStation.has(code)) {
      byStation.set(code, []);
    }
    byStation.get(code).push(row);
  }

  const stationRows = [];
  for (const [code, rows] of byStation.entries()) {
    rows.sort((a, b) => new Date(a.dataTime) - new Date(b.dataTime));
    const latest = rows.at(-1);
    const latestDepth = Number(Math.abs(Number(latest.dataValue)).toFixed(2));

    const latestTs = new Date(latest.dataTime).getTime();
    const weekAgoTarget = latestTs - 7 * 24 * 60 * 60 * 1000;
    const weekAgoRow =
      rows.find((r) => new Date(r.dataTime).getTime() >= weekAgoTarget) || rows[0];
    const earliestRow = rows[0];

    const change7d = Number(
      (latestDepth - Math.abs(Number(weekAgoRow.dataValue))).toFixed(2)
    );
    const change30d = Number(
      (latestDepth - Math.abs(Number(earliestRow.dataValue))).toFixed(2)
    );

    const moderateThreshold = 14.0;
    const criticalThreshold = 18.0;

    stationRows.push({
      id: code,
      name: latest.stationName || code,
      location: `${latest.tehsil && latest.tehsil !== "-" ? latest.tehsil : "Nagpur"}, Maharashtra`,
      tehsil: latest.tehsil && latest.tehsil !== "-" ? latest.tehsil : "Nagpur",
      zone: latest.majorBasin || "CGWB Live Telemetry",
      lat: Number(latest.latitude ?? 21.1458),
      lng: Number(latest.longitude ?? 79.0882),
      aquifer_type: latest.wellAquiferType || "CGWB Telemetric Piezometer",
      well_depth_m: Number(latest.wellDepth ?? 45.0),
      moderate_threshold_m: moderateThreshold,
      critical_threshold_m: criticalThreshold,
      current_level_m: latestDepth,
      change_7d_m: change7d,
      change_30d_m: change30d,
      change_90d_m: change30d,
      risk: classifyRisk(latestDepth, moderateThreshold, criticalThreshold),
      trend: classifyTrend(change7d),
      sensor_status:
        String(latest.stationStatus || "").toLowerCase() === "active"
          ? "online"
          : "delayed",
      reliability_pct: 98,
      last_measurement: new Date(latest.dataTime).toISOString(),
      fluctuation_index: Number(Math.abs(change7d).toFixed(2)),
      active_alert_id: null,
    });
  }

  const { error } = await supabase
    .from("stations")
    .upsert(stationRows, { onConflict: "id" });

  if (error) {
    throw new Error(`Failed to upsert live India-WRIS stations: ${error.message}`);
  }

  return {
    fetchedRecords: allRecords.length,
    syncedStations: stationRows.length,
    startDate: startStr,
    endDate: endStr,
  };
}

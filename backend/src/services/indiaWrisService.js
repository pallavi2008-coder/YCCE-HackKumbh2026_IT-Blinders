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
 * for Nagpur District (CGWB & Maharashtra GW) and upserts latest station state + readings into Supabase.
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
  const agencies = ["CGWB", "Maharashtra GW"];
  for (const agencyName of agencies) {
    for (let page = 0; page < maxPages; page += 1) {
      const params = new URLSearchParams({
        stateName: "Maharashtra",
        districtName: "Nagpur",
        agencyName,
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

  // Match existing stations by name so Maharashtra GW stations update existing DWLR-NGP-* rows cleanly
  const { data: existingStations } = await supabase.from("stations").select("id, name");
  const existingIdByName = new Map(
    (existingStations || []).map((s) => [String(s.name || "").trim().toLowerCase(), s.id])
  );

  const stationRows = [];
  const readingRows = [];
  for (const [code, rows] of byStation.entries()) {
    rows.sort((a, b) => new Date(a.dataTime) - new Date(b.dataTime));
    const latest = rows.at(-1);
    const stationName = latest.stationName || code;
    const resolvedId =
      existingIdByName.get(String(stationName).trim().toLowerCase()) || code;
    const latestDepth = Number(Math.abs(Number(latest.dataValue)).toFixed(2));

    // Preserve original signed telemetry readings in station_readings (daily average per date)
    const dailyBuckets = new Map();
    for (const r of rows) {
      const dateStr = String(r.dataTime).slice(0, 10);
      const val = Number(r.dataValue);
      if (!Number.isFinite(val)) continue;
      if (!dailyBuckets.has(dateStr)) dailyBuckets.set(dateStr, []);
      dailyBuckets.get(dateStr).push(val);
    }
    for (const [dateStr, vals] of dailyBuckets.entries()) {
      const avg = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
      readingRows.push({
        station_id: resolvedId,
        measured_at: `${dateStr}T00:00:00.000Z`,
        level_m: avg,
      });
    }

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
      id: resolvedId,
      name: stationName,
      location: `${latest.tehsil && latest.tehsil !== "-" ? latest.tehsil : "Nagpur"}, Maharashtra`,
      tehsil: latest.tehsil && latest.tehsil !== "-" ? latest.tehsil : "Nagpur",
      zone: latest.majorBasin || `${latest.agencyName || "India-WRIS"} Live Telemetry`,
      lat: Number(latest.latitude ?? 21.1458),
      lng: Number(latest.longitude ?? 79.0882),
      aquifer_type: latest.wellAquiferType || `${latest.agencyName || "DWLR"} Telemetric Piezometer`,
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

  // Persist raw-sign daily readings into public.station_readings (ignore if unique index not yet migrated)
  let syncedReadings = 0;
  if (readingRows.length > 0) {
    const { error: readErr } = await supabase
      .from("station_readings")
      .upsert(readingRows, { onConflict: "station_id,measured_at", ignoreDuplicates: false });
    if (!readErr) {
      syncedReadings = readingRows.length;
    }
  }

  return {
    fetchedRecords: allRecords.length,
    syncedStations: stationRows.length,
    syncedReadings,
    startDate: startStr,
    endDate: endStr,
  };
}

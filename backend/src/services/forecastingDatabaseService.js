import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  validateStationData,
  analyzeStationGroundwater,
  forecastStation,
  evaluateForecastBacktest,
  assessStationRisk,
  roundTo,
} from "../../../analytics/data-analytics/src/index.js";
import { hasServiceRoleKey, supabase } from "../config/supabase.js";
import { syncLiveIndiaWrisToSupabase } from "./indiaWrisService.js";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROCESSED_TIMESERIES_PATH = path.resolve(
  CURRENT_DIR,
  "../../../analytics/data-analytics/data/processed/historical-daily-timeseries.json"
);

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const STALE_THRESHOLD_DAYS = 14;
const ALLOWED_HORIZONS = new Set([7, 15, 30]);

function normalizeRiskLabel(level) {
  if (!level) return "Insufficient Data";
  if (level === "Low") return "Safe";
  return level;
}

function classifyDirection(slopePerDay) {
  if (!Number.isFinite(slopePerDay)) return "Stable";
  if (slopePerDay > 0.003) return "Rising";
  if (slopePerDay < -0.003) return "Falling";
  return "Stable";
}

function toDdmmyyyyHhMm(isoDateStr) {
  const [yyyy, mm, dd] = String(isoDateStr).slice(0, 10).split("-");
  return `${dd}-${mm}-${yyyy} 00:00`;
}

function buildCombinedStationReadingsMap(dbStations, dbReadings, processedJson) {
  const processedByName = new Map();
  for (const st of processedJson.stations || []) {
    processedByName.set(String(st.station || "").trim().toLowerCase(), st);
  }

  const dbReadingsByStationId = new Map();
  for (const r of dbReadings || []) {
    if (!dbReadingsByStationId.has(r.station_id)) {
      dbReadingsByStationId.set(r.station_id, []);
    }
    dbReadingsByStationId.get(r.station_id).push(r);
  }

  return (dbStations || []).map((dbStation) => {
    const key = String(dbStation.name || "").trim().toLowerCase();
    const processed = processedByName.get(key);
    const meta = processed?.sourceMetadata || {};
    const byDate = new Map();

    // 1. Load historical processed daily series (preserving original sign)
    for (const d of processed?.dailySeries || []) {
      const val = Number(d.avgMeter);
      if (!Number.isFinite(val)) continue;
      byDate.set(d.date, {
        station: dbStation.name,
        latitude: Number(dbStation.lat ?? meta.latitude ?? 0),
        longitude: Number(dbStation.lng ?? meta.longitude ?? 0),
        rlMsl: meta.rlMsl ?? null,
        rawTimestamp: toDdmmyyyyHhMm(d.date),
        rawTelemetryStr: String(val),
        rawTelemetryMeter: val,
      });
    }

    // 2. Overlay live Supabase station_readings (India-WRIS readings take precedence)
    for (const r of dbReadingsByStationId.get(dbStation.id) || []) {
      const dateStr = String(r.measured_at).slice(0, 10);
      const val = Number(r.level_m);
      if (!Number.isFinite(val)) continue;
      byDate.set(dateStr, {
        station: dbStation.name,
        latitude: Number(dbStation.lat ?? 0),
        longitude: Number(dbStation.lng ?? 0),
        rlMsl: meta.rlMsl ?? null,
        rawTimestamp: toDdmmyyyyHhMm(dateStr),
        rawTelemetryStr: String(r.level_m),
        rawTelemetryMeter: val,
      });
    }

    const mergedReadings = [...byDate.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([, rec]) => rec);

    return {
      dbStation,
      stationGroup: {
        station: dbStation.name,
        agency: dbStation.aquifer_type || meta.agency || "DWLR Network",
        state: "Maharashtra",
        district: "Nagpur",
        tehsil: dbStation.tehsil || meta.tehsil || "Nagpur",
        river: meta.river || "-",
        basin: dbStation.zone || meta.basin || "-",
        latitude: Number(dbStation.lat),
        longitude: Number(dbStation.lng),
        rlMsl: meta.rlMsl ?? null,
        readings: mergedReadings,
      },
    };
  });
}

function buildForecastExplanation(stationAnalytics, forecast, currentRisk, predictedRisk, isStale, daysOld) {
  if (!forecast.forecastAvailable) {
    return forecast.reason || "Insufficient Data for Forecasting";
  }

  const parts = [forecast.modelDetails?.explanation];
  if (predictedRisk === "Critical" || predictedRisk === "High") {
    parts.push(
      `Forecasted risk is ${predictedRisk} (current: ${currentRisk}) based on decline momentum (${stationAnalytics.trend?.recentWindowRateMeterPerYear ?? 0} m/yr recent rate) and historical water-level position.`
    );
  } else {
    parts.push(`Projected trajectory remains in ${predictedRisk} tier.`);
  }
  if (isStale) {
    parts.push(`Stale-data notice: latest measurement is ${daysOld} days old (${forecast.baselineDate}).`);
  }
  return parts.filter(Boolean).join(" ");
}

export function stationMatchesJurisdiction(station, jurisdictions) {
  if (!jurisdictions || jurisdictions.length === 0) return false;
  const stTehsil = String(station.tehsil || "").trim().toLowerCase();
  const stName = String(station.stationName || station.name || "").trim().toLowerCase();
  const stLocation = String(station.location || "").trim().toLowerCase();

  return jurisdictions.some((j) => {
    if (j.station_id && j.station_id === (station.stationId || station.id)) return true;
    const area = String(j.area_name || "").trim().toLowerCase();
    if (!area) return false;
    if (area.includes("all")) return true;
    return stTehsil === area || stName === area || stLocation.includes(area);
  });
}

/**
 * Generates groundwater forecasts (7, 15, 30 days) for all Nagpur stations using
 * real historical readings + Supabase India-WRIS station_readings.
 */
export async function generateStationForecasts({ horizonDays = 15, persist = false } = {}) {
  const safeHorizon = ALLOWED_HORIZONS.has(Number(horizonDays)) ? Number(horizonDays) : 15;
  if (!supabase) {
    throw new Error("Supabase client is not configured.");
  }

  const [{ data: dbStations, error: stErr }, { data: dbReadings }] = await Promise.all([
    supabase.from("stations").select("*").order("id"),
    supabase.from("station_readings").select("*").order("measured_at", { ascending: true }),
  ]);

  if (stErr) throw new Error(stErr.message);

  let processedJson = { stations: [] };
  if (fs.existsSync(PROCESSED_TIMESERIES_PATH)) {
    processedJson = JSON.parse(fs.readFileSync(PROCESSED_TIMESERIES_PATH, "utf8"));
  }

  const combined = buildCombinedStationReadingsMap(dbStations, dbReadings, processedJson);
  const generatedAt = new Date().toISOString();
  const todayMs = Date.now();

  const stationForecasts = [];
  const forecastRowsToPersist = [];

  for (const { dbStation, stationGroup } of combined) {
    const validatedStation = validateStationData(stationGroup);
    const analytics = analyzeStationGroundwater(validatedStation);
    const currentRiskObj = assessStationRisk(analytics);
    const currentRisk = normalizeRiskLabel(currentRiskObj.riskLevel);
    const forecast = forecastStation(analytics);
    const backtest = evaluateForecastBacktest(analytics, safeHorizon);

    if (!forecast.forecastAvailable) {
      stationForecasts.push({
        stationId: dbStation.id,
        stationName: dbStation.name,
        tehsil: dbStation.tehsil,
        location: dbStation.location,
        lat: Number(dbStation.lat),
        lng: Number(dbStation.lng),
        forecastAvailable: false,
        statusLabel: "Insufficient Data for Forecasting",
        reason: forecast.reason,
        confidence: forecast.confidence,
        currentLevelMeter: analytics.usableStats?.latestMeter ?? null,
        latestMeasurementDate: analytics.usableStats?.endDate || dbStation.last_measurement?.slice(0, 10) || null,
        predictedLevelMeter: null,
        predictedChangeMeter: null,
        direction: "Stable",
        currentRisk,
        predictedRisk: "Insufficient Data",
        crisisWarning: false,
        isStale: true,
        staleWarning: "Insufficient daily readings (< 45 usable days) for reliable forecasting.",
        generatedAt,
        horizonDays: safeHorizon,
        model: "Damped Blended Linear Trend (OLS)",
        backtest,
        historicalSeries: (analytics.dailySeries || []).slice(-60),
        forecastSeries: [],
        explanation: forecast.reason,
      });
      continue;
    }

    const latestMs = Date.parse(`${forecast.baselineDate}T00:00:00.000Z`);
    const daysSinceLatest = Math.max(0, Math.floor((todayMs - latestMs) / MS_PER_DAY));
    const isStale = daysSinceLatest > STALE_THRESHOLD_DAYS;

    const horizonSeries =
      safeHorizon === 7
        ? forecast.forecast7Day
        : safeHorizon === 15
          ? forecast.forecast15Day
          : forecast.forecast30Day;

    const horizonEnd = horizonSeries[horizonSeries.length - 1];
    const predictedChange = roundTo(horizonEnd.predictedMeter - forecast.baselineMeter, 3);
    const slope = forecast.modelDetails?.blendedSlopePerDayMeter || 0;
    const direction = classifyDirection(slope);

    // Evaluate future risk by projecting analytics with forecasted end point
    const projectedStats = {
      ...analytics.usableStats,
      latestMeter: horizonEnd.predictedMeter,
      endDate: horizonEnd.date,
      minMeter: Math.min(analytics.usableStats.minMeter, horizonEnd.predictedMeter),
      maxMeter: Math.max(analytics.usableStats.maxMeter, horizonEnd.predictedMeter),
    };
    const projectedRiskObj = assessStationRisk({
      ...analytics,
      usableStats: projectedStats,
    });
    const predictedRisk = normalizeRiskLabel(projectedRiskObj.riskLevel);
    const crisisWarning =
      predictedRisk === "Critical" ||
      predictedRisk === "High" ||
      (direction === "Falling" && predictedRisk !== "Safe");

    const explanation = buildForecastExplanation(
      analytics,
      forecast,
      currentRisk,
      predictedRisk,
      isStale,
      daysSinceLatest
    );

    const staleWarning = isStale
      ? `Stale Data Warning: Latest recorded reading is from ${forecast.baselineDate} (${daysSinceLatest} days ago). Sync India-WRIS readings before acting on this forecast.`
      : null;

    if (persist && hasServiceRoleKey) {
      for (const h of [7, 15, 30]) {
        const subSeries =
          h === 7 ? forecast.forecast7Day : h === 15 ? forecast.forecast15Day : forecast.forecast30Day;
        for (const pt of subSeries) {
          forecastRowsToPersist.push({
            station_id: dbStation.id,
            generated_at: generatedAt,
            predicted_date: pt.date,
            horizon_days: h,
            predicted_level_m: pt.predictedMeter,
            lower_bound_m: pt.lowerBoundMeter,
            upper_bound_m: pt.upperBoundMeter,
            forecast_model: forecast.modelDetails.algorithm,
            predicted_risk: predictedRisk,
            confidence: forecast.confidence,
            mae_m: backtest.maeMeter,
            rmse_m: backtest.rmseMeter ?? forecast.modelDetails.recentRmseMeter,
            is_stale: isStale,
            explanation,
          });
        }
      }
    }

    stationForecasts.push({
      stationId: dbStation.id,
      stationName: dbStation.name,
      tehsil: dbStation.tehsil,
      location: dbStation.location,
      lat: Number(dbStation.lat),
      lng: Number(dbStation.lng),
      forecastAvailable: true,
      statusLabel: "Forecast Ready",
      measurementUnit: forecast.measurementUnit,
      confidence: forecast.confidence,
      currentLevelMeter: forecast.baselineMeter,
      latestMeasurementDate: forecast.baselineDate,
      daysSinceLatest,
      isStale,
      staleWarning,
      predictedLevelMeter: horizonEnd.predictedMeter,
      predictedDate: horizonEnd.date,
      predictedChangeMeter: predictedChange,
      lowerBoundMeter: horizonEnd.lowerBoundMeter,
      upperBoundMeter: horizonEnd.upperBoundMeter,
      direction,
      currentRisk,
      predictedRisk,
      riskScore: projectedRiskObj.riskScore,
      crisisWarning,
      generatedAt,
      horizonDays: safeHorizon,
      model: forecast.modelDetails.algorithm,
      modelDetails: forecast.modelDetails,
      backtest,
      historicalSeries: (analytics.dailySeries || []).slice(-60),
      forecastSeries: horizonSeries,
      explanation,
    });
  }

  if (persist && hasServiceRoleKey && forecastRowsToPersist.length > 0) {
    // Upsert in batches of 500 to keep payload compact
    for (let i = 0; i < forecastRowsToPersist.length; i += 500) {
      const batch = forecastRowsToPersist.slice(i, i + 500);
      await supabase
        .from("station_forecasts")
        .upsert(batch, { onConflict: "station_id,horizon_days,predicted_date" });
    }
  }

  return {
    generatedAt,
    horizonDays: safeHorizon,
    totalStations: stationForecasts.length,
    forecastableCount: stationForecasts.filter((f) => f.forecastAvailable).length,
    earlyWarningsCount: stationForecasts.filter((f) => f.crisisWarning).length,
    forecasts: stationForecasts,
  };
}

/**
 * Refreshes live India-WRIS readings into Supabase and persists updated forecasts.
 */
export async function refreshForecastsWithLiveTelemetry({ horizonDays = 15 } = {}) {
  const liveSync = await syncLiveIndiaWrisToSupabase({ days: 45, maxPages: 3 }).catch(
    (err) => ({ error: err.message })
  );
  const result = await generateStationForecasts({ horizonDays, persist: true });
  return { liveSync, ...result };
}

/**
 * Creates a Pending Review preventive action in `public.decisions` for a predicted crisis,
 * strictly deduplicated per (station_id, Forecast-<horizon>D) and NEVER auto-approved.
 */
export async function proposePreventiveActionForForecast({
  stationId,
  horizonDays,
  actorUser,
  actorProfile,
}) {
  const { forecasts } = await generateStationForecasts({ horizonDays, persist: false });
  const target = forecasts.find((f) => f.stationId === stationId);
  if (!target) {
    throw new Error(`Station '${stationId}' not found.`);
  }
  if (!target.forecastAvailable) {
    throw new Error("Cannot generate preventive intervention: Insufficient Data for Forecasting.");
  }

  const ruleTag = `Forecast-${target.horizonDays}D`;
  const { data: existingList } = await supabase
    .from("decisions")
    .select("id, status, rule_basis")
    .eq("station_id", stationId)
    .eq("rule_basis", ruleTag)
    .not("status", "in", '("Verified and Closed","Completed","Dismissed")');

  if (existingList && existingList.length > 0) {
    return {
      alreadyExists: true,
      decision: existingList[0],
      message: `A preventive recommendation (${existingList[0].id}) already exists for ${target.stationName} (${ruleTag}).`,
    };
  }

  const now = new Date().toISOString();
  const newId = `DEC-F${target.horizonDays}-${Date.now().toString().slice(-4)}`;
  const priority = target.predictedRisk === "Critical" ? "P1 — Immediate" : "P2 — High";
  const urgency = target.horizonDays <= 7 ? "Within 48 Hours" : "Within 7 Days";

  const { data: created, error } = await supabase
    .from("decisions")
    .insert({
      id: newId,
      priority,
      urgency_score: target.predictedRisk === "Critical" ? 90 : 75,
      station_id: target.stationId,
      affected_location: `${target.stationName} (${target.tehsil})`,
      detected_condition: `${target.horizonDays}-Day Forecast predicts ${target.predictedRisk} risk (projected ${target.predictedLevelMeter} m vs ${target.currentLevelMeter} m latest).`,
      evidence: target.explanation,
      recommended_action: `Initiate preventive groundwater conservation & borewell inspection at ${target.stationName} (${target.tehsil}) prior to ${target.predictedDate}.`,
      urgency,
      expected_outcome: `Mitigate projected ${target.predictedRisk} stress over the next ${target.horizonDays} days.`,
      data_reliability_pct: target.confidence === "High" ? 95 : target.confidence === "Moderate" ? 85 : 70,
      status: "Pending Review",
      rule_basis: ruleTag,
      updated_at: now,
    })
    .select()
    .single();

  if (error) {
    throw new Error(error.message);
  }

  await supabase.from("action_logs").insert({
    decision_id: newId,
    actor_id: actorUser.id,
    actor_name: actorProfile?.full_name || actorUser.email,
    actor_role: "super_admin",
    action_type: "FORECAST_RECOMMENDATION_CREATED",
    from_status: null,
    to_status: "Pending Review",
    remarks: `Generated from ${target.horizonDays}-day forecast (${target.predictedRisk}).`,
  });

  return {
    alreadyExists: false,
    decision: created,
    message: `Created Pending Review recommendation ${newId} for Super Admin approval.`,
  };
}

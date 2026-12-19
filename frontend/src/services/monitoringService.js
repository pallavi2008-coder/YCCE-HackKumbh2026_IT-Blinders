import { apiClient, checkBackendHealth } from './apiClient';
import { checkSupabaseHealth, supabase } from '../lib/supabaseClient';
import { DATA_PROVENANCE, NAGPUR_STATIONS, DEMONSTRATION_ALERTS } from '../data/nagpurStations';

const DEMO_STATION_MAP = new Map(NAGPUR_STATIONS.map((s) => [s.id, s]));

function buildDeterministicExplainability(row) {
  const depth = Number(row.current_level_m ?? 0);
  const modT = Number(row.moderate_threshold_m ?? 14);
  const critT = Number(row.critical_threshold_m ?? 18);
  const change30d = Number(row.change_30d_m ?? 0);
  const rel = Number(row.reliability_pct ?? 100);
  const risk = String(row.risk || 'safe').toLowerCase();

  return [
    {
      factor: 'Observed Water Depth vs Threshold',
      metric: `${depth.toFixed(2)} m bgl`,
      severity: risk,
      detail:
        depth >= critT
          ? `Exceeds critical threshold (${critT} m bgl).`
          : depth >= modT
            ? `Exceeds moderate threshold (${modT} m bgl; critical at ${critT} m).`
            : `Within safe operating range (moderate threshold ${modT} m bgl).`,
    },
    {
      factor: '30-Day Water-Level Trend',
      metric: `${change30d >= 0 ? '+' : ''}${change30d.toFixed(2)} m`,
      severity: change30d > 0.5 ? 'critical' : change30d > 0.15 ? 'moderate' : 'safe',
      detail:
        change30d > 0.15
          ? '30-day depth increase indicates net groundwater drawdown.'
          : '30-day level is stable or recovering.',
    },
    {
      factor: 'Telemetry & Sensor Reliability',
      metric: `${rel}% (${row.sensor_status || 'online'})`,
      severity: rel < 70 ? 'critical' : rel < 90 ? 'moderate' : 'safe',
      detail: 'Derived from Supabase DWLR station telemetry status and QC reliability score.',
    },
  ];
}

function mapSupabaseStation(row) {
  const fallback = DEMO_STATION_MAP.get(row.id);
  return {
    id: row.id,
    name: row.name,
    location: row.location,
    tehsil: row.tehsil,
    zone: row.zone,
    lat: Number(row.lat),
    lng: Number(row.lng),
    aquiferType: row.aquifer_type,
    wellDepthM: Number(row.well_depth_m),
    moderateThresholdM: Number(row.moderate_threshold_m),
    criticalThresholdM: Number(row.critical_threshold_m),
    currentLevelM: Number(row.current_level_m),
    change7dM: Number(row.change_7d_m ?? 0),
    change30dM: Number(row.change_30d_m ?? 0),
    change90dM: Number(row.change_90d_m ?? 0),
    risk: row.risk,
    trend: row.trend,
    sensorStatus: row.sensor_status,
    reliabilityPct: Number(row.reliability_pct ?? 100),
    lastMeasurement: row.last_measurement,
    fluctuationIndex: Number(row.fluctuation_index ?? 0),
    activeAlertId: row.active_alert_id,
    dataSourceType: row.data_source_type || 'LIVE_EXTERNAL',
    measurementConvention: row.measurement_convention || 'depth_bgl_m',
    series: fallback?.series || [],
    explainability: fallback?.explainability || buildDeterministicExplainability(row),
    crisisTimeline: fallback?.crisisTimeline || [],
  };
}

/**
 * Monitoring Service Adapter
 * ---------------------------------------------------------------------------
 * Routes station telemetry through the RBAC-protected Express API (`GET /api/stations`)
 * when authenticated, falling back to Supabase direct query or demo data if offline.
 */
export async function fetchMonitoringSnapshot(accessToken = null) {
  const [health, supabaseHealth] = await Promise.all([
    checkBackendHealth(),
    checkSupabaseHealth(),
  ]);

  let stationRows = null;
  let apiProvenance = null;

  if (accessToken) {
    try {
      const apiRes = await apiClient.get('/stations', {
        params: { limit: 200 },
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (Array.isArray(apiRes.data?.stations) && apiRes.data.stations.length > 0) {
        stationRows = apiRes.data.stations;
        apiProvenance = apiRes.data.provenance || null;
      }
    } catch {
      // Fall back to direct Supabase read if Express API is temporarily unreachable
    }
  }

  if (!stationRows) {
    const stationsRes = await supabase.from('stations').select('*').order('id');
    if (!stationsRes.error && Array.isArray(stationsRes.data) && stationsRes.data.length > 0) {
      stationRows = stationsRes.data;
    }
  }

  const hasLiveStations = Array.isArray(stationRows) && stationRows.length > 0;
  const stations = hasLiveStations
    ? stationRows.map(mapSupabaseStation)
    : NAGPUR_STATIONS;

  const totalStations = stations.length;
  const safeCount = stations.filter((s) => s.risk === 'safe').length;
  const moderateCount = stations.filter((s) => s.risk === 'moderate').length;
  const criticalCount = stations.filter((s) => s.risk === 'critical').length;
  const onlineCount = stations.filter((s) => s.sensorStatus === 'online').length;
  const avgLevelM = Number(
    (stations.reduce((acc, s) => acc + s.currentLevelM, 0) / totalStations).toFixed(2)
  );
  const avgChange30dM = Number(
    (stations.reduce((acc, s) => acc + s.change30dM, 0) / totalStations).toFixed(2)
  );
  const activeAlertsCount = DEMONSTRATION_ALERTS.filter((a) => a.status !== 'Resolved').length;
  const avgReliability = Math.round(
    stations.reduce((acc, s) => acc + s.reliabilityPct, 0) / totalStations
  );

  return {
    provenance: hasLiveStations
      ? {
          ...DATA_PROVENANCE,
          mode: 'SUPABASE_LIVE',
          dataSourceType: apiProvenance?.dataSourceType || 'LIVE_EXTERNAL',
          measurementConvention: apiProvenance?.defaultConvention || 'depth_bgl_m',
          label: apiProvenance
            ? 'Express API · Supabase Live DWLR'
            : 'Supabase Live Telemetry (DWLR)',
          lastSyncIso: new Date().toISOString(),
        }
      : {
          ...DATA_PROVENANCE,
          dataSourceType: 'SIMULATED_DEMO',
        },
    backendHealth: health,
    supabaseHealth,
    stations,
    summary: {
      totalStations,
      onlineCount,
      safeCount,
      moderateCount,
      criticalCount,
      avgLevelM,
      avgChange30dM,
      activeAlertsCount,
      dataCoveragePct: avgReliability,
      operationalStatus: criticalCount >= 3 ? 'ELEVATED CRISIS WATCH' : 'NOMINAL',
    },
  };
}

/**
 * Generates regional aggregate time series for 7D / 30D / 90D / 1Y views
 * by averaging station series (or focusing on a selected station).
 */
export function getTrendSeriesForScope(stations, stationId = 'REGIONAL_AVG', horizonKey = '30D') {
  if (!stations || stations.length === 0) return [];

  const minDaysMap = {
    '7D': -7,
    '30D': -30,
    '90D': -90,
    '1Y': -360,
  };
  const minDay = minDaysMap[horizonKey] ?? -30;

  if (stationId !== 'REGIONAL_AVG') {
    const target = stations.find((s) => s.id === stationId) || stations[0];
    return target.series.filter((pt) => pt.daysFromNow >= minDay);
  }

  // Build regional aggregate across all stations aligned by daysFromNow
  const template = stations[0].series.filter((pt) => pt.daysFromNow >= minDay);
  const avgThreshold = Number(
    (stations.reduce((sum, s) => sum + s.criticalThresholdM, 0) / stations.length).toFixed(2)
  );

  return template.map((pt) => {
    const matching = stations.map(
      (s) => s.series.find((x) => x.daysFromNow === pt.daysFromNow) || pt
    );
    const actualVals = matching.map((m) => m.actual).filter((v) => v !== null);
    const forecastVals = matching.map((m) => m.forecast).filter((v) => v !== null);
    const lowVals = matching.map((m) => m.forecastLow).filter((v) => v !== null);
    const highVals = matching.map((m) => m.forecastHigh).filter((v) => v !== null);

    const avg = (arr) =>
      arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : null;

    return {
      date: pt.date,
      daysFromNow: pt.daysFromNow,
      actual: avg(actualVals),
      forecast: avg(forecastVals),
      forecastLow: avg(lowVals),
      forecastHigh: avg(highVals),
      criticalThreshold: avgThreshold,
      isForecast: pt.isForecast,
    };
  });
}

/**
 * Generates actionable intelligence insights directly backed by station telemetry.
 */
export function deriveIntelligenceInsights(stations) {
  if (!stations || stations.length === 0) return [];

  const insights = [];
  const rapidDecline = [...stations]
    .filter((s) => s.change30dM >= 1.2)
    .sort((a, b) => b.change30dM - a.change30dM);

  if (rapidDecline.length > 0) {
    const top = rapidDecline[0];
    insights.push({
      id: 'INS-01',
      title: 'Accelerated Industrial Corridor Drawdown',
      severity: 'critical',
      evidence: `${rapidDecline.length} stations declined >1.2 m in 30 days; steepest drop at ${top.name} (+${top.change30dM.toFixed(2)} m).`,
      affectedStation: `${top.id} · ${top.tehsil}`,
      timeInfo: 'Last 30 days',
    });
  }

  const highVariance = [...stations]
    .filter((s) => s.fluctuationIndex >= 0.7)
    .sort((a, b) => b.fluctuationIndex - a.fluctuationIndex);

  if (highVariance.length > 0) {
    const top = highVariance[0];
    insights.push({
      id: 'INS-02',
      title: 'Unusual Sub-Daily Pumping Fluctuations',
      severity: 'moderate',
      evidence: `Variance index ${top.fluctuationIndex.toFixed(2)} indicates intermittent high-capacity extraction cycles.`,
      affectedStation: `${top.id} · ${top.name}`,
      timeInfo: 'Past 14 days',
    });
  }

  const emerging = stations.filter(
    (s) => s.risk === 'moderate' && s.criticalThresholdM - s.currentLevelM <= 2.0
  );
  if (emerging.length > 0) {
    const names = emerging.map((s) => s.tehsil).join(', ');
    insights.push({
      id: 'INS-03',
      title: 'Emerging Pre-Critical Pockets Identified',
      severity: 'moderate',
      evidence: `${emerging.length} moderate-risk stations sit within 2.0 m of critical breach (${names}).`,
      affectedStation: emerging[0].id,
      timeInfo: 'Projected 30–60d window',
    });
  }

  const delayedSensors = stations.filter((s) => s.sensorStatus === 'delayed' || s.reliabilityPct < 90);
  if (delayedSensors.length > 0) {
    insights.push({
      id: 'INS-04',
      title: 'DWLR Telemetry Quality & Uplink Lag',
      severity: 'moderate',
      evidence: `${delayedSensors.length} stations (${delayedSensors.map((s) => s.id).join(', ')}) show packet integrity <90% or delayed uplink.`,
      affectedStation: `${delayedSensors[0].id} · ${delayedSensors[0].tehsil}`,
      timeInfo: 'Real-time audit',
    });
  }

  const recovering = stations.filter((s) => s.trend === 'rising');
  if (recovering.length > 0) {
    insights.push({
      id: 'INS-05',
      title: 'Canal Command Recharge Stability',
      severity: 'safe',
      evidence: `${recovering.length} northern/eastern stations (Ramtek, Parseoni) show net positive water table recovery.`,
      affectedStation: `${recovering[0].id} · ${recovering[0].tehsil}`,
      timeInfo: 'Last 30 days',
    });
  }

  return insights;
}

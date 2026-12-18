/**
 * dashboardData.js
 *
 * Formats analytics, forecasts, risk assessments, and alerts into Recharts-ready
 * and Leaflet-ready JSON payloads for Member 1 (React) and Member 2 (Express).
 */

import fs from "node:fs";
import path from "node:path";
import { roundTo } from "./groundwaterAnalytics.js";
import { DEFAULT_PROCESSED_DIR } from "./dataValidation.js";

const TIER_COLOR_MAP = {
  Critical: "#dc2626",
  High: "#f97316",
  Moderate: "#eab308",
  Low: "#16a34a",
  "Insufficient Data": "#6b7280",
};

/**
 * Builds Nagpur district-wide monthly average telemetry series for Recharts <LineChart>.
 * @param {Array<object>} stationAnalyticsList
 * @returns {Array<object>}
 */
function buildDistrictMonthlySeries(stationAnalyticsList) {
  const byMonth = new Map();

  for (const st of stationAnalyticsList) {
    for (const m of st.monthlySeries || []) {
      if (!byMonth.has(m.month)) {
        byMonth.set(m.month, []);
      }
      byMonth.get(m.month).push(m.averageMeter);
    }
  }

  return [...byMonth.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, vals]) => ({
      month,
      averageMeter: roundTo(vals.reduce((a, b) => a + b, 0) / vals.length, 3),
      minStationMeanMeter: roundTo(Math.min(...vals), 3),
      maxStationMeanMeter: roundTo(Math.max(...vals), 3),
      reportingStations: vals.length,
    }));
}

/**
 * Builds the Nagpur District Overview payload for the main React dashboard.
 *
 * @param {object} pipelineResult - Output of runNagpurAnalyticsPipeline()
 * @param {object} [options]
 * @returns {object}
 */
export function buildOverviewDashboardPayload(pipelineResult, options = {}) {
  const topN = options.topN || 15;
  const maxAlerts = options.maxAlerts || 25;

  const { districtAnalytics, districtRisk, districtAlerts, stationBundles } =
    pipelineResult;

  const tierMap = Object.fromEntries(
    districtRisk.riskDistribution.map((d) => [d.level, d.count])
  );

  return {
    generatedAt: new Date().toISOString(),
    district: "Nagpur",
    state: "Maharashtra",
    measurementInfo: {
      column: "Groundwater Level Telemetry 6 Hourly (meter)",
      unit: "meter (raw telemetry)",
      convention: "UNCONFIRMED_TELEMETRY_METER",
      mbglThresholdsApplied: false,
      note: "Values preserve original CSV telemetry units. Most stations record negative values that rise toward 0 after monsoon; positive values and spikes are flagged in dataQuality.",
    },
    kpis: {
      totalStations: districtAnalytics.stationCount,
      activeStations: districtAnalytics.activeStationCount,
      totalRawReadings: districtAnalytics.summary.totalRows,
      validReadings: districtAnalytics.summary.validCount,
      suspectReadings: districtAnalytics.summary.suspectCount,
      invalidReadings: districtAnalytics.summary.invalidCount,
      districtLatestAverageMeter: districtAnalytics.districtLatestAverageMeter,
      averageRiskScore: districtRisk.averageRiskScore,
      criticalStations: tierMap.Critical || 0,
      highRiskStations: tierMap.High || 0,
      totalAlerts: districtAlerts.totalAlerts,
    },
    charts: {
      // Ready for Recharts <PieChart> or <BarChart>
      riskDistribution: districtRisk.riskDistribution.map((item) => ({
        name: item.level,
        count: item.count,
        percentage: item.percentage,
        color: TIER_COLOR_MAP[item.level] || "#6b7280",
      })),
      // Ready for Recharts <BarChart>
      topRiskStations: districtRisk.stations
        .filter((s) => s.riskScore !== null)
        .slice(0, topN)
        .map((s) => ({
          station: s.station,
          tehsil: s.tehsil,
          riskScore: s.riskScore,
          riskLevel: s.riskLevel,
          color: s.color,
          latestMeter: s.latestMeter,
          annualizedRateMeterPerYear: s.annualizedRateMeterPerYear,
        })),
      // Ready for Recharts <LineChart> / <AreaChart>
      districtMonthlyTrend: buildDistrictMonthlySeries(
        stationBundles.map((b) => b.analytics)
      ),
      // Ready for react-leaflet <CircleMarker>
      mapMarkers: districtRisk.stations
        .filter((s) => s.latitude !== null && s.longitude !== null)
        .map((s) => ({
          station: s.station,
          tehsil: s.tehsil,
          latitude: s.latitude,
          longitude: s.longitude,
          riskScore: s.riskScore,
          riskLevel: s.riskLevel,
          color: s.color,
          latestMeter: s.latestMeter,
        })),
    },
    alertsSummary: districtAlerts.countsBySeverity,
    recentAlerts: districtAlerts.alerts.slice(0, maxAlerts),
  };
}

/**
 * Builds the detailed station payload (stats, risk, 7/30-day forecast, alerts, Recharts series).
 *
 * @param {object} stationBundle - { analytics, risk, forecast, alerts }
 * @param {object} [options]
 * @param {number} [options.historyDays=90] - Number of recent historical days to merge with forecast
 * @param {number} [options.horizon=30] - Forecast horizon to include (7 or 30)
 * @returns {object}
 */
export function buildStationDashboardPayload(stationBundle, options = {}) {
  const historyDays = Math.max(14, options.historyDays || 90);
  const horizon = options.horizon === 7 ? 7 : 30;

  const { analytics, risk, forecast, alerts } = stationBundle;
  const recentDaily = (analytics.dailySeries || []).slice(-historyDays);

  const historySeries = recentDaily.map((d) => ({
    date: d.date,
    type: "historical",
    actualMeter: d.avgMeter,
    minMeter: d.minMeter,
    maxMeter: d.maxMeter,
    predictedMeter: null,
    confidenceRange: null,
  }));

  const forecastPoints = forecast?.forecastAvailable
    ? horizon === 7
      ? forecast.forecast7Day
      : forecast.forecast30Day
    : [];

  // Connect the final historical point seamlessly to the forecast line in Recharts
  if (historySeries.length > 0 && forecastPoints.length > 0) {
    historySeries[historySeries.length - 1].predictedMeter =
      historySeries[historySeries.length - 1].actualMeter;
  }

  const futureSeries = forecastPoints.map((pt) => ({
    date: pt.date,
    type: "forecast",
    actualMeter: null,
    minMeter: null,
    maxMeter: null,
    predictedMeter: pt.predictedMeter,
    lowerBoundMeter: pt.lowerBoundMeter,
    upperBoundMeter: pt.upperBoundMeter,
    confidenceRange: [pt.lowerBoundMeter, pt.upperBoundMeter],
  }));

  return {
    stationMeta: {
      station: analytics.station,
      agency: analytics.agency,
      district: analytics.district,
      tehsil: analytics.tehsil,
      latitude: analytics.latitude,
      longitude: analytics.longitude,
      rlMsl: analytics.rlMsl,
      measurementUnit: analytics.measurementUnit,
      measurementConvention: analytics.measurementConvention,
    },
    dataQuality: analytics.dataQuality,
    rawNumericStats: analytics.rawNumericStats,
    usableStats: analytics.usableStats,
    trend: analytics.trend,
    risk,
    forecast: {
      forecastAvailable: forecast.forecastAvailable,
      confidence: forecast.confidence,
      reason: forecast.reason || null,
      modelDetails: forecast.modelDetails || null,
      summary7DayEnd: forecast.summary7DayEnd || null,
      summary30DayEnd: forecast.summary30DayEnd || null,
    },
    alerts,
    charts: {
      monthlyTrend: analytics.monthlySeries,
      dailyAndForecast: [...historySeries, ...futureSeries],
    },
  };
}

/**
 * Saves Stage 2 analytics, forecasting, risk distribution, alerts, and Recharts
 * dashboard JSON outputs into data/processed/ for Member 1 & Member 2 inspection.
 *
 * @param {object} pipelineResult - Output of runNagpurAnalyticsPipeline()
 * @param {string} [outputDir=DEFAULT_PROCESSED_DIR]
 * @returns {object} Paths of saved JSON files
 */
export function saveStage2DashboardOutputs(
  pipelineResult,
  outputDir = DEFAULT_PROCESSED_DIR
) {
  fs.mkdirSync(outputDir, { recursive: true });

  const overview = buildOverviewDashboardPayload(pipelineResult, {
    topN: 91,
    maxAlerts: 100,
  });

  const stationsAnalytics = pipelineResult.stationBundles.map((b) =>
    buildStationDashboardPayload(b, { historyDays: 90, horizon: 30 })
  );

  const overviewPath = path.join(outputDir, "dashboard-overview.json");
  const riskAlertsPath = path.join(outputDir, "district-risk-and-alerts.json");
  const stationsAnalyticsPath = path.join(
    outputDir,
    "stations-analytics-and-forecasts.json"
  );

  fs.writeFileSync(overviewPath, JSON.stringify(overview, null, 2), "utf8");
  fs.writeFileSync(
    riskAlertsPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        sourceFile: pipelineResult.sourceFile,
        districtRisk: pipelineResult.districtRisk,
        districtAlerts: pipelineResult.districtAlerts,
      },
      null,
      2
    ),
    "utf8"
  );
  fs.writeFileSync(
    stationsAnalyticsPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        sourceFile: pipelineResult.sourceFile,
        stationCount: stationsAnalytics.length,
        stations: stationsAnalytics,
      },
      null,
      2
    ),
    "utf8"
  );

  return {
    outputDir,
    files: {
      dashboardOverview: overviewPath,
      districtRiskAndAlerts: riskAlertsPath,
      stationsAnalyticsAndForecasts: stationsAnalyticsPath,
    },
  };
}

/**
 * alertEngine.js
 *
 * Configurable rule engine generating station-level and district-level groundwater
 * alerts for:
 *  - High / Critical telemetry risk stations
 *  - Rapid downward telemetry trends
 *  - Stations near their historical minimum telemetry level
 *  - Projected 30-day downward drops
 *  - Telemetry sensor/data-quality anomalies (spikes, positive offsets, sentinels)
 */

import { roundTo } from "./groundwaterAnalytics.js";

export const DEFAULT_ALERT_CONFIG = {
  criticalRiskThreshold: 75,
  highRiskThreshold: 55,
  rapidAnnualDeclineThresholdMeter: -2.0, // <= -2.0 m/year
  historicalLowMarginRatio: 0.1, // Within 10% of station's historical lowest reading
  forecast30DayDropThresholdMeter: -0.5, // Forecasted 30-day drop >= 0.5 m
  suspectRatioThreshold: 0.1, // >= 10% suspect/invalid rows triggers sensor audit alert
};

const SEVERITY_ORDER = { Critical: 3, High: 2, Warning: 1, Info: 0 };

/**
 * Generates alerts for a single station using its analytics, risk, and forecast outputs.
 *
 * @param {object} params
 * @param {object} params.analytics - Output of analyzeStationGroundwater()
 * @param {object} params.risk - Output of assessStationRisk()
 * @param {object} [params.forecast] - Output of forecastStation()
 * @param {object} [userConfig]
 * @returns {Array<object>}
 */
export function generateStationAlerts(
  { analytics, risk, forecast },
  userConfig = {}
) {
  const config = { ...DEFAULT_ALERT_CONFIG, ...userConfig };
  const alerts = [];
  const stationName = analytics?.station || risk?.station || "UNKNOWN";
  const tehsil = analytics?.tehsil || "Unspecified";
  const stats = analytics?.usableStats || {};
  const quality = analytics?.dataQuality || {};
  const flags = quality.flagCounts || {};

  // 1. Risk tier alerts
  if (risk?.riskScore !== null) {
    if (risk.riskScore >= config.criticalRiskThreshold) {
      alerts.push({
        station: stationName,
        tehsil,
        code: "CRITICAL_RISK_STATION",
        severity: "Critical",
        category: "Groundwater Stress",
        message: `${stationName} reached Critical risk (${risk.riskScore}/100) at ${stats.latestMeter} m.`,
        metricValue: risk.riskScore,
      });
    } else if (risk.riskScore >= config.highRiskThreshold) {
      alerts.push({
        station: stationName,
        tehsil,
        code: "HIGH_RISK_STATION",
        severity: "High",
        category: "Groundwater Stress",
        message: `${stationName} is at High risk (${risk.riskScore}/100) at ${stats.latestMeter} m.`,
        metricValue: risk.riskScore,
      });
    }
  }

  // 2. Rapid decline rate alert
  const annualRate = analytics?.trend?.annualizedRateMeterPerYear;
  if (
    Number.isFinite(annualRate) &&
    annualRate <= config.rapidAnnualDeclineThresholdMeter
  ) {
    alerts.push({
      station: stationName,
      tehsil,
      code: "RAPID_TELEMETRY_DECLINE",
      severity: "High",
      category: "Trend Depletion",
      message: `${stationName} shows rapid telemetry decline of ${annualRate} m/year.`,
      metricValue: annualRate,
    });
  }

  // 3. Near historical minimum alert
  if (
    stats.dayCount >= 30 &&
    stats.maxMeter !== null &&
    stats.minMeter !== null
  ) {
    const range = stats.maxMeter - stats.minMeter;
    if (range > 0) {
      const distanceFromMin = stats.latestMeter - stats.minMeter;
      if (distanceFromMin / range <= config.historicalLowMarginRatio) {
        alerts.push({
          station: stationName,
          tehsil,
          code: "NEAR_HISTORICAL_LOW",
          severity: "Warning",
          category: "Baseline Proximity",
          message: `${stationName} (${stats.latestMeter} m) is within ${roundTo(
            config.historicalLowMarginRatio * 100,
            0
          )}% of its historical minimum (${stats.minMeter} m).`,
          metricValue: stats.latestMeter,
        });
      }
    }
  }

  // 4. Forecast 30-day downward shift alert
  if (forecast?.forecastAvailable && forecast.summary30DayEnd) {
    const projectedChange =
      forecast.summary30DayEnd.predictedMeter - forecast.baselineMeter;
    if (projectedChange <= config.forecast30DayDropThresholdMeter) {
      alerts.push({
        station: stationName,
        tehsil,
        code: "PROJECTED_30DAY_DROP",
        severity: "Warning",
        category: "Forecast",
        message: `30-day forecast projects a ${roundTo(projectedChange, 2)} m drop at ${stationName} (to ${forecast.summary30DayEnd.predictedMeter} m by ${forecast.summary30DayEnd.date}).`,
        metricValue: roundTo(projectedChange, 3),
      });
    }
  }

  // 5. Data-quality & telemetry spike alert (helps operators fix faulty sensors)
  const suspectOrInvalidCount =
    (quality.suspectCount || 0) + (quality.invalidCount || 0);
  const badRatio =
    quality.totalRows > 0 ? suspectOrInvalidCount / quality.totalRows : 0;

  if (
    badRatio >= config.suspectRatioThreshold ||
    (flags.OUT_OF_PLAUSIBLE_RANGE || 0) > 0
  ) {
    alerts.push({
      station: stationName,
      tehsil,
      code: "TELEMETRY_QUALITY_AUDIT",
      severity: (flags.OUT_OF_PLAUSIBLE_RANGE || 0) > 0 ? "Warning" : "Info",
      category: "Sensor Quality",
      message: `${stationName} has ${suspectOrInvalidCount}/${quality.totalRows} flagged readings (${roundTo(
        badRatio * 100,
        1
      )}%; out-of-range spikes: ${flags.OUT_OF_PLAUSIBLE_RANGE || 0}, positive: ${
        flags.POSITIVE_TELEMETRY || 0
      }).`,
      metricValue: roundTo(badRatio * 100, 1),
    });
  }

  return alerts;
}

/**
 * Generates and summarizes all alerts across Nagpur district.
 * @param {Array<{ analytics: object, risk: object, forecast?: object }>} stationBundles
 * @param {object} [alertConfig]
 * @returns {object}
 */
export function generateDistrictAlerts(stationBundles, alertConfig = {}) {
  const allAlerts = [];
  for (const bundle of stationBundles || []) {
    allAlerts.push(...generateStationAlerts(bundle, alertConfig));
  }

  allAlerts.sort(
    (a, b) =>
      (SEVERITY_ORDER[b.severity] || 0) - (SEVERITY_ORDER[a.severity] || 0)
  );

  const countsBySeverity = { Critical: 0, High: 0, Warning: 0, Info: 0 };
  for (const alert of allAlerts) {
    countsBySeverity[alert.severity] =
      (countsBySeverity[alert.severity] || 0) + 1;
  }

  return {
    totalAlerts: allAlerts.length,
    countsBySeverity,
    alerts: allAlerts,
  };
}

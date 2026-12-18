/**
 * riskAssessment.js
 *
 * Computes configurable station-wise risk indicators and district-level risk distribution.
 *
 * IMPORTANT MEASUREMENT COMPLIANCE:
 * Because the CSV's telemetry sign/datum convention is not explicitly documented
 * in column metadata, this module does NOT apply unconfirmed mbgl depth thresholds.
 * Instead, it evaluates unit-safe & telemetry-relative indicators:
 *   1. Long-term telemetry decline rate (m/year)
 *   2. Recent 90-day decline momentum (m/year)
 *   3. Station's own historical low-level position (0-100% of observed range)
 *   4. Extreme low-telemetry magnitude (configurable relative benchmark)
 */

import { roundTo } from "./groundwaterAnalytics.js";

export const DEFAULT_RISK_CONFIG = {
  minUsableDaysForRisk: 30,
  maxSevereAnnualDeclineMeter: -3.0, // <= -3.0 m/yr decline -> 100 decline sub-score
  maxSevereRecentDeclineMeter: -4.0, // <= -4.0 m/yr recent drop -> 100 momentum sub-score
  deepTelemetryBenchmarkMeter: -35.0, // Configurable relative telemetry reference (NOT an mbgl cutoff)
  weights: {
    longTermDecline: 0.35,
    recentDecline: 0.25,
    historicalLowPosition: 0.25,
    lowTelemetryMagnitude: 0.15,
  },
  tiers: [
    { level: "Low", min: 0, max: 29, color: "#16a34a" },
    { level: "Moderate", min: 30, max: 54, color: "#eab308" },
    { level: "High", min: 55, max: 74, color: "#f97316" },
    { level: "Critical", min: 75, max: 100, color: "#dc2626" },
  ],
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function getTier(score, tiers) {
  return (
    tiers.find((t) => score >= t.min && score <= t.max) ||
    tiers[tiers.length - 1]
  );
}

/**
 * Assesses risk for a single analyzed station.
 *
 * @param {object} stationAnalytics - Output of analyzeStationGroundwater()
 * @param {object} [userConfig]
 * @returns {object}
 */
export function assessStationRisk(stationAnalytics, userConfig = {}) {
  const config = {
    ...DEFAULT_RISK_CONFIG,
    ...userConfig,
    weights: { ...DEFAULT_RISK_CONFIG.weights, ...(userConfig.weights || {}) },
  };

  const stats = stationAnalytics?.usableStats || {};
  const trend = stationAnalytics?.trend || {};
  const quality = stationAnalytics?.dataQuality || {};

  if ((stats.dayCount || 0) < config.minUsableDaysForRisk) {
    return {
      station: stationAnalytics?.station || "UNKNOWN",
      tehsil: stationAnalytics?.tehsil || "Unspecified",
      latitude: stationAnalytics?.latitude ?? null,
      longitude: stationAnalytics?.longitude ?? null,
      riskScore: null,
      riskLevel: "Insufficient Data",
      color: "#6b7280",
      measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
      mbglThresholdsApplied: false,
      reason: `Only ${stats.dayCount || 0} usable days (minimum ${config.minUsableDaysForRisk} needed).`,
      indicators: null,
    };
  }

  // 1. Long-term decline score (only negative slope = declining telemetry adds stress)
  const annualSlope = trend.annualizedRateMeterPerYear || 0;
  const longTermDeclineScore =
    annualSlope < 0
      ? clamp((annualSlope / config.maxSevereAnnualDeclineMeter) * 100, 0, 100)
      : 0;

  // 2. Recent momentum score
  const recentSlope = trend.recentWindowRateMeterPerYear || 0;
  const recentDeclineScore =
    recentSlope < 0
      ? clamp((recentSlope / config.maxSevereRecentDeclineMeter) * 100, 0, 100)
      : 0;

  // 3. Historical low-level position (unit-invariant: 100 = at historical minMeter)
  const range = stats.maxMeter - stats.minMeter;
  const historicalLowPositionScore =
    range > 0
      ? clamp(((stats.maxMeter - stats.latestMeter) / range) * 100, 0, 100)
      : 0;

  // 4. Relative telemetry magnitude (for negative readings far below 0)
  const lowTelemetryMagnitudeScore =
    stats.latestMeter < 0
      ? clamp(
          (stats.latestMeter / config.deepTelemetryBenchmarkMeter) * 100,
          0,
          100
        )
      : 0;

  const w = config.weights;
  const rawScore =
    longTermDeclineScore * w.longTermDecline +
    recentDeclineScore * w.recentDecline +
    historicalLowPositionScore * w.historicalLowPosition +
    lowTelemetryMagnitudeScore * w.lowTelemetryMagnitude;

  const riskScore = roundTo(clamp(rawScore, 0, 100), 1);
  const tier = getTier(riskScore, config.tiers);

  return {
    station: stationAnalytics.station,
    tehsil: stationAnalytics.tehsil,
    latitude: stationAnalytics.latitude,
    longitude: stationAnalytics.longitude,
    riskScore,
    riskLevel: tier.level,
    color: tier.color,
    measurementConvention: "UNCONFIRMED_TELEMETRY_METER",
    mbglThresholdsApplied: false,
    latestMeter: stats.latestMeter,
    latestDate: stats.endDate,
    annualizedRateMeterPerYear: trend.annualizedRateMeterPerYear,
    recentWindowRateMeterPerYear: trend.recentWindowRateMeterPerYear,
    validRatio: quality.validRatio,
    indicators: {
      longTermDeclineScore: roundTo(longTermDeclineScore, 1),
      recentDeclineScore: roundTo(recentDeclineScore, 1),
      historicalLowPositionScore: roundTo(historicalLowPositionScore, 1),
      lowTelemetryMagnitudeScore: roundTo(lowTelemetryMagnitudeScore, 1),
    },
  };
}

/**
 * Computes station rankings and district-level risk distribution across all stations.
 *
 * @param {Array<object>} stationAnalyticsList
 * @param {object} [riskConfig]
 * @returns {object}
 */
export function assessDistrictRisk(stationAnalyticsList, riskConfig = {}) {
  const assessed = (stationAnalyticsList || []).map((st) =>
    assessStationRisk(st, riskConfig)
  );

  // Rank stations with numeric risk scores highest-first, Insufficient Data last
  assessed.sort((a, b) => {
    if (a.riskScore === null && b.riskScore === null) return 0;
    if (a.riskScore === null) return 1;
    if (b.riskScore === null) return -1;
    return b.riskScore - a.riskScore;
  });

  const distribution = {
    Critical: 0,
    High: 0,
    Moderate: 0,
    Low: 0,
    "Insufficient Data": 0,
  };

  for (const item of assessed) {
    distribution[item.riskLevel] = (distribution[item.riskLevel] || 0) + 1;
  }

  const scoredStations = assessed.filter((s) => s.riskScore !== null);
  const averageRiskScore =
    scoredStations.length > 0
      ? roundTo(
          scoredStations.reduce((sum, s) => sum + s.riskScore, 0) /
            scoredStations.length,
          1
        )
      : 0;

  return {
    totalStations: assessed.length,
    scoredStations: scoredStations.length,
    averageRiskScore,
    mbglThresholdsApplied: false,
    riskDistribution: Object.entries(distribution).map(([level, count]) => ({
      level,
      count,
      percentage:
        assessed.length > 0 ? roundTo((count / assessed.length) * 100, 1) : 0,
    })),
    stations: assessed,
  };
}

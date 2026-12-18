/**
 * crisisDecisionEngine.js
 *
 * JALRAKSHAK Master Prompt 03 — Sections 4, 5 & 6
 * Explainable Groundwater Crisis Decision Engine, Early-Warning System &
 * Intervention Recommendation Generator.
 *
 * Implements the exact 8 risk levels:
 *   NORMAL, WATCH, MODERATE, HIGH, CRITICAL,
 *   INSUFFICIENT_DATA, SENSOR_QUALITY_ISSUE, CONVENTION_UNCONFIRMED
 *
 * Non-negotiable guarantees:
 * - A faulty sensor NEVER independently triggers an aquifer depletion crisis.
 * - Unconfirmed measurement conventions NEVER generate directional depletion crises.
 * - Configurable internal operational thresholds are explicitly documented as NOT official CGWB criteria.
 * - Interventions are evidence-based recommendations requiring human approval for consequential actions.
 */

import { roundTo } from "./groundwaterAnalytics.js";
import {
  CONDITION_CLASSIFICATIONS,
  MEASUREMENT_CONVENTIONS,
  classifyGroundwaterCondition,
  getDepletionSignForConvention,
} from "./sensorQualityEngine.js";
import { runMultiModelForecast } from "./advancedForecasting.js";

export const RISK_LEVELS = {
  NORMAL: "NORMAL",
  WATCH: "WATCH",
  MODERATE: "MODERATE",
  HIGH: "HIGH",
  CRITICAL: "CRITICAL",
  INSUFFICIENT_DATA: "INSUFFICIENT_DATA",
  SENSOR_QUALITY_ISSUE: "SENSOR_QUALITY_ISSUE",
  CONVENTION_UNCONFIRMED: "CONVENTION_UNCONFIRMED",
};

const RISK_SEVERITY_RANK = {
  NORMAL: 0,
  WATCH: 1,
  MODERATE: 2,
  HIGH: 3,
  CRITICAL: 4,
};

/**
 * Configurable internal operational thresholds (NOT official CGWB/DWLR statutory limits).
 */
export const DEFAULT_CRISIS_THRESHOLDS = {
  documentationNote:
    "Internal configurable JALRAKSHAK operational thresholds; not represented as official CGWB/GSDA statutory criteria.",
  watchScoreMin: 25,
  moderateScoreMin: 45,
  highScoreMin: 65,
  criticalScoreMin: 82,
  rapidDeclineRatePerDayM: 0.08,
  forecastStressShift30dM: 0.6,
};

/**
 * Generates an actionable, role-routed intervention recommendation based on risk level.
 */
export function generateInterventionRecommendation({
  stationId,
  stationName,
  tehsil = "Nagpur",
  riskLevel,
  alertCategory,
  riskJustification,
  horizonDays = 30,
}) {
  const now = new Date();
  const createdAt = now.toISOString();
  const id = `INT-${stationId.replace(/[^A-Z0-9]/gi, "").slice(-6)}-${Date.now().toString().slice(-4)}`;

  const addHours = (h) => new Date(now.getTime() + h * 3600 * 1000).toISOString();

  const templates = {
    [RISK_LEVELS.SENSOR_QUALITY_ISSUE]: {
      priority: "P2 — Sensor Audit",
      responsibleRole: "field_officer",
      suggestedDeadlineUtc: addHours(48),
      recommendedAction: `Dispatch Field Officer to inspect DWLR piezometer calibration, telemetry uplink, and battery at ${stationName} (${tehsil}) before making any aquifer crisis decision.`,
      humanApprovalRequired: false,
    },
    [RISK_LEVELS.CONVENTION_UNCONFIRMED]: {
      priority: "P3 — Metadata Verification",
      responsibleRole: "water_manager",
      suggestedDeadlineUtc: addHours(72),
      recommendedAction: `Confirm vertical measurement datum (depth_bgl_m vs piezometric_head_msl_m) for ${stationName} with GSDA/CGWB station log prior to enabling depletion alerts.`,
      humanApprovalRequired: true,
    },
    [RISK_LEVELS.WATCH]: {
      priority: "P3 — Advisory",
      responsibleRole: "water_manager",
      suggestedDeadlineUtc: addHours(168),
      recommendedAction: `Increase monitoring review cadence at ${stationName}, verify sensor health, and compare upcoming readings against seasonal baseline.`,
      humanApprovalRequired: false,
    },
    [RISK_LEVELS.MODERATE]: {
      priority: "P2 — Operational",
      responsibleRole: "water_manager",
      suggestedDeadlineUtc: addHours(120),
      recommendedAction: `Schedule field verification at ${stationName} (${tehsil}), review local groundwater extraction pressure where evidence exists, and assess feasible local recharge structures.`,
      humanApprovalRequired: false,
    },
    [RISK_LEVELS.HIGH]: {
      priority: "P1 — High Priority",
      responsibleRole: "water_manager",
      suggestedDeadlineUtc: addHours(72),
      recommendedAction: `Prioritize field inspection at ${stationName} (${tehsil}), notify responsible Water Manager & Admin Officer, evaluate feasible recharge options, and review local water-demand management.`,
      humanApprovalRequired: true,
    },
    [RISK_LEVELS.CRITICAL]: {
      priority: "P1 — Immediate Crisis Case",
      responsibleRole: "super_admin",
      suggestedDeadlineUtc: addHours(24),
      recommendedAction: `Escalate priority groundwater crisis case for ${stationName} (${tehsil}) to Super Admin & Policymaker; mandate urgent field verification and human-approved demand/extraction mitigation workflow.`,
      humanApprovalRequired: true,
    },
  };

  const tpl = templates[riskLevel];
  if (!tpl) return null;

  return {
    interventionId: id,
    stationId,
    stationName,
    tehsil,
    relatedAlertCategory: alertCategory,
    riskLevel,
    riskJustification,
    recommendedAction: tpl.recommendedAction,
    responsibleRole: tpl.responsibleRole,
    priority: tpl.priority,
    suggestedDeadlineUtc: tpl.suggestedDeadlineUtc,
    horizonDays,
    status: tpl.humanApprovalRequired
      ? "Recommended (Human Approval Required)"
      : "Recommended",
    humanApprovalRequired: tpl.humanApprovalRequired,
    disclaimer:
      "Advisory recommendation only — not automatic enforcement. Recharge interventions are not guaranteed to restore groundwater levels.",
    createdAt,
  };
}

/**
 * Evaluates a station's full Crisis Decision Profile combining Sensor QC,
 * Real Depletion Discrimination, Multi-Model Forecast, Thresholds & Weather.
 */
export function evaluateStationCrisisDecision(
  rawObservations = [],
  {
    stationId = "UNKNOWN",
    stationName = "Unknown Station",
    tehsil = "Nagpur",
    measurementConvention = MEASUREMENT_CONVENTIONS.UNCONFIRMED,
    dataSourceType = "HISTORICAL_DATASET",
    moderateThresholdM = null,
    criticalThresholdM = null,
    weatherContext = null,
    horizonDays = 30,
    thresholds = {},
  } = {}
) {
  const startedAt = Date.now();
  const generatedAt = new Date().toISOString();
  const cfg = { ...DEFAULT_CRISIS_THRESHOLDS, ...thresholds };

  // 1. Sensor QC + Real Depletion vs Sensor Failure discrimination
  const condition = classifyGroundwaterCondition(rawObservations, {
    stationId,
    measurementConvention,
  });

  // 2. Multi-model forecast (strictly QC-gated)
  const forecast = runMultiModelForecast(rawObservations, {
    stationId,
    stationName,
    horizonDays,
    measurementConvention,
    dataSourceType,
    weatherContext,
  });

  // Hard Safety Gate A: Sensor failure NEVER triggers aquifer depletion crisis
  if (condition.classification === CONDITION_CLASSIFICATIONS.SENSOR_FAILURE) {
    const intervention = generateInterventionRecommendation({
      stationId,
      stationName,
      tehsil,
      riskLevel: RISK_LEVELS.SENSOR_QUALITY_ISSUE,
      alertCategory: "SENSOR_QUALITY",
      riskJustification: condition.explanation,
      horizonDays,
    });
    return {
      stationId,
      stationName,
      tehsil,
      generatedAt,
      riskLevel: RISK_LEVELS.SENSOR_QUALITY_ISSUE,
      riskScore: null,
      stressType: "SENSOR_MALFUNCTION",
      alertCategory: "SENSOR_QUALITY",
      confidence: condition.confidenceScore >= 0.85 ? "High" : "Moderate",
      humanVerificationRequired: true,
      contributingFactors: [
        `Sensor fault detected: ${condition.faultType}`,
        `QC quality score: ${condition.qcSummary?.counts ? `${condition.qcSummary.counts.VALID}/${condition.qcSummary.counts.total} valid` : "degraded"}`,
      ],
      evidence: condition.evidence,
      limitations: [
        "Aquifer depletion crisis alerts are suppressed while sensor telemetry is faulty.",
      ],
      recommendedNextAction: intervention.recommendedAction,
      intervention,
      condition,
      forecastSummary: {
        status: forecast.status,
        forecastAvailable: forecast.forecastAvailable,
        horizonDays,
      },
      thresholdPolicy: cfg.documentationNote,
      dataSourceType,
      measurementConvention,
      processingTimeMs: Date.now() - startedAt,
    };
  }

  // Hard Safety Gate B: Unconfirmed measurement convention
  const depletionSign = getDepletionSignForConvention(measurementConvention);
  if (depletionSign === null) {
    const intervention = generateInterventionRecommendation({
      stationId,
      stationName,
      tehsil,
      riskLevel: RISK_LEVELS.CONVENTION_UNCONFIRMED,
      alertCategory: "CONVENTION_UNCONFIRMED",
      riskJustification: condition.explanation,
      horizonDays,
    });
    return {
      stationId,
      stationName,
      tehsil,
      generatedAt,
      riskLevel: RISK_LEVELS.CONVENTION_UNCONFIRMED,
      riskScore: null,
      stressType: "INSUFFICIENT_EVIDENCE",
      alertCategory: "CONVENTION_UNCONFIRMED",
      confidence: "Low",
      humanVerificationRequired: true,
      contributingFactors: [
        `Unconfirmed measurement convention: '${measurementConvention}'`,
      ],
      evidence: condition.evidence,
      limitations: [
        "Directional depletion risk cannot be computed without confirming whether increasing values mean falling or rising water levels.",
      ],
      recommendedNextAction: intervention.recommendedAction,
      intervention,
      condition,
      forecastSummary: {
        status: forecast.status,
        forecastAvailable: forecast.forecastAvailable,
        predictedDirection: forecast.predictedDirection || "UNCONFIRMED_CONVENTION",
        horizonDays,
      },
      thresholdPolicy: cfg.documentationNote,
      dataSourceType,
      measurementConvention,
      processingTimeMs: Date.now() - startedAt,
    };
  }

  // Hard Safety Gate C: Insufficient valid observations
  if (condition.classification === CONDITION_CLASSIFICATIONS.UNCONFIRMED) {
    return {
      stationId,
      stationName,
      tehsil,
      generatedAt,
      riskLevel: RISK_LEVELS.INSUFFICIENT_DATA,
      riskScore: null,
      stressType: "INSUFFICIENT_EVIDENCE",
      alertCategory: "INSUFFICIENT_EVIDENCE",
      confidence: "Low",
      humanVerificationRequired: true,
      contributingFactors: ["Insufficient valid observations for persistence verification."],
      evidence: condition.evidence,
      limitations: [condition.explanation],
      recommendedNextAction: "Continue collecting validated DWLR telemetry before classifying risk.",
      intervention: null,
      condition,
      forecastSummary: {
        status: forecast.status,
        forecastAvailable: forecast.forecastAvailable,
        horizonDays,
      },
      thresholdPolicy: cfg.documentationNote,
      dataSourceType,
      measurementConvention,
      processingTimeMs: Date.now() - startedAt,
    };
  }

  // 3. Defensible multi-factor risk scoring (0-100) for verified observations
  let score = 0;
  const factors = [];
  let observedStress = false;
  let forecastedStress = false;

  // Factor A: Observed sustained depletion (up to 40 pts)
  if (condition.classification === CONDITION_CLASSIFICATIONS.GENUINE_DEPLETION) {
    observedStress = true;
    const rate = condition.evidence?.depletionRatePerDayM || 0;
    const pts = Math.min(40, Math.round(22 + (rate / cfg.rapidDeclineRatePerDayM) * 18));
    score += pts;
    factors.push(
      `Sustained observed depletion (${condition.evidence?.depletionShiftM} m shift at ${rate} m/day)`
    );
  } else if (condition.classification === CONDITION_CLASSIFICATIONS.RECHARGE_RECOVERY) {
    factors.push("Observed groundwater recharge recovery reduces stress score");
  }

  // Factor B: Station threshold proximity (up to 30 pts, only if verified depth_bgl_m & thresholds given)
  const latestVal =
    forecast.currentVerifiedObservation?.levelM ??
    rawObservations
      .map((o) => Number(o.value ?? o.level_m))
      .filter(Number.isFinite)
      .at(-1);

  if (
    measurementConvention === MEASUREMENT_CONVENTIONS.DEPTH_BGL_M &&
    Number.isFinite(latestVal) &&
    Number.isFinite(Number(criticalThresholdM)) &&
    Number(criticalThresholdM) > 0
  ) {
    const crit = Number(criticalThresholdM);
    const mod = Number(moderateThresholdM || crit * 0.78);
    if (latestVal >= crit) {
      observedStress = true;
      score += 30;
      factors.push(`Observed depth (${latestVal} m) exceeds configured critical threshold (${crit} m)`);
    } else if (latestVal >= mod) {
      observedStress = true;
      score += 18;
      factors.push(`Observed depth (${latestVal} m) exceeds configured moderate threshold (${mod} m)`);
    }
  }

  // Factor C: Forecasted groundwater stress (up to 20 pts)
  if (forecast.forecastAvailable && forecast.predictedDirection === "FALLING_GROUNDWATER") {
    const signedProjectedShift = (forecast.predictedDeltaM || 0) * depletionSign;
    if (signedProjectedShift >= cfg.forecastStressShift30dM) {
      forecastedStress = true;
      score += 20;
      factors.push(
        `${horizonDays}-day forecast projects further decline (${roundTo(signedProjectedShift, 2)} m via ${forecast.model.name})`
      );
    } else if (signedProjectedShift >= 0.2) {
      forecastedStress = true;
      score += 10;
      factors.push(`${horizonDays}-day forecast projects gradual decline (${roundTo(signedProjectedShift, 2)} m)`);
    }
  }

  // Factor D: Rainfall deficit context (up to 10 pts)
  if (weatherContext?.available && weatherContext.summary?.rainfall30dMm !== null) {
    if (weatherContext.summary.rainfall30dMm < 10) {
      score += 10;
      factors.push(`Dry meteorological context (${weatherContext.summary.rainfall30dMm} mm observed in last 30 days via Open-Meteo)`);
    } else if (weatherContext.summary.rainfall30dMm > 60) {
      score = Math.max(0, score - 5);
      factors.push(`Recent rainfall (${weatherContext.summary.rainfall30dMm} mm / 30d) provides recharge buffer`);
    }
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  let riskLevel = RISK_LEVELS.NORMAL;
  if (finalScore >= cfg.criticalScoreMin) riskLevel = RISK_LEVELS.CRITICAL;
  else if (finalScore >= cfg.highScoreMin) riskLevel = RISK_LEVELS.HIGH;
  else if (finalScore >= cfg.moderateScoreMin) riskLevel = RISK_LEVELS.MODERATE;
  else if (finalScore >= cfg.watchScoreMin) riskLevel = RISK_LEVELS.WATCH;

  // Guard: low sensor quality degrades confidence and requires human verification
  const qcScore = forecast.sensorQuality?.qualityScorePct ?? 100;
  const lowSensorConfidence = qcScore < 75;
  if (lowSensorConfidence && riskLevel === RISK_LEVELS.CRITICAL) {
    riskLevel = RISK_LEVELS.HIGH;
    factors.push(`Downgraded from CRITICAL to HIGH pending human verification due to moderate/low sensor quality (${qcScore}%).`);
  }

  const stressType = observedStress
    ? "OBSERVED_STRESS"
    : forecastedStress
      ? "FORECASTED_STRESS"
      : "NONE";

  const alertCategory =
    riskLevel === RISK_LEVELS.NORMAL ? "NONE" : "AQUIFER_DEPLETION";

  const intervention =
    riskLevel === RISK_LEVELS.NORMAL
      ? null
      : generateInterventionRecommendation({
          stationId,
          stationName,
          tehsil,
          riskLevel,
          alertCategory,
          riskJustification: factors.join("; ") || condition.explanation,
          horizonDays,
        });

  const confidence =
    lowSensorConfidence
      ? "Low"
      : condition.confidenceScore >= 0.85 && forecast.forecastAvailable
        ? "High"
        : "Moderate";

  return {
    stationId,
    stationName,
    tehsil,
    generatedAt,
    riskLevel,
    riskScore: finalScore,
    stressType,
    alertCategory,
    confidence,
    humanVerificationRequired:
      lowSensorConfidence ||
      riskLevel === RISK_LEVELS.HIGH ||
      riskLevel === RISK_LEVELS.CRITICAL,
    contributingFactors: factors.length > 0 ? factors : ["Groundwater telemetry within normal operational bounds."],
    evidence: {
      conditionEvidence: condition.evidence,
      forecastDeltaM: forecast.predictedDeltaM ?? null,
      forecastModel: forecast.model?.name || null,
      rainfall30dMm: weatherContext?.summary?.rainfall30dMm ?? null,
    },
    limitations: [
      ...(forecast.limitations || []),
      cfg.documentationNote,
    ],
    recommendedNextAction:
      intervention?.recommendedAction || "Continue standard DWLR telemetry monitoring.",
    intervention,
    condition,
    forecastSummary: {
      status: forecast.status,
      forecastAvailable: forecast.forecastAvailable,
      horizonDays,
      model: forecast.model?.name || null,
      predictedDirection: forecast.predictedDirection || null,
      predictedEndLevelM: forecast.predictedEndObservation?.predictedLevelM ?? null,
      backtestRmse: forecast.backtest?.bestRmse ?? null,
    },
    thresholdPolicy: cfg.documentationNote,
    dataSourceType,
    measurementConvention,
    processingTimeMs: Date.now() - startedAt,
  };
}

/**
 * Evaluates early-warning deduplication, escalation, and downgrade against
 * existing active alerts (strictly keeping SENSOR_QUALITY separate from AQUIFER_DEPLETION).
 */
export function evaluateWarningAction(decisionProfile, existingActiveAlerts = []) {
  const matching = existingActiveAlerts.filter(
    (a) =>
      a.station_id === decisionProfile.stationId &&
      a.status !== "Resolved" &&
      (a.category || "AQUIFER_DEPLETION") === decisionProfile.alertCategory
  );

  if (decisionProfile.riskLevel === RISK_LEVELS.NORMAL) {
    if (matching.length > 0) {
      return {
        action: "RESOLVE_OR_DOWNGRADE",
        existingAlertIds: matching.map((a) => a.id),
        reason: "Station conditions recovered to NORMAL.",
      };
    }
    return { action: "NO_ALERT_NEEDED", existingAlertIds: [], reason: "Normal conditions." };
  }

  if (decisionProfile.riskLevel === RISK_LEVELS.INSUFFICIENT_DATA) {
    return { action: "NO_ALERT_NEEDED", existingAlertIds: [], reason: "Insufficient evidence." };
  }

  if (matching.length === 0) {
    return {
      action: "CREATE_NEW_WARNING",
      alertCategory: decisionProfile.alertCategory,
      severity:
        decisionProfile.riskLevel === RISK_LEVELS.CRITICAL
          ? "critical"
          : decisionProfile.riskLevel === RISK_LEVELS.HIGH ||
              decisionProfile.riskLevel === RISK_LEVELS.SENSOR_QUALITY_ISSUE
            ? "moderate"
            : "moderate",
      reason: `New ${decisionProfile.alertCategory} warning triggered (${decisionProfile.riskLevel}).`,
    };
  }

  // Deduplicate / Escalate check
  const highestExistingRank = Math.max(
    ...matching.map((a) =>
      a.severity === "critical"
        ? RISK_SEVERITY_RANK.CRITICAL
        : a.severity === "moderate"
          ? RISK_SEVERITY_RANK.MODERATE
          : RISK_SEVERITY_RANK.WATCH
    )
  );
  const newRank = RISK_SEVERITY_RANK[decisionProfile.riskLevel] ?? 1;

  if (newRank > highestExistingRank) {
    return {
      action: "ESCALATE_EXISTING_WARNING",
      existingAlertIds: matching.map((a) => a.id),
      fromRank: highestExistingRank,
      toRiskLevel: decisionProfile.riskLevel,
      reason: `Risk escalated to ${decisionProfile.riskLevel}.`,
    };
  }

  return {
    action: "DEDUPLICATED_SKIP",
    existingAlertIds: matching.map((a) => a.id),
    reason: "Active warning already exists at equal or higher severity — duplicate suppressed.",
  };
}

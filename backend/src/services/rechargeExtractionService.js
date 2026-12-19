import {
  DATA_PROVENANCE_TYPES,
  MEASUREMENT_CONVENTIONS,
} from "../config/rbac.js";
import { supabase } from "../config/supabase.js";
import { fetchMeteorologicalContext } from "./meteorologicalService.js";
import { computeStationIntelligence } from "./groundwaterIntelligenceService.js";
import { roundTo } from "../../../analytics/data-analytics/src/index.js";

/**
 * Module 2 — Recharge and Extraction Analytics Service.
 *
 * Scientific & Data-Honesty Rules:
 *  - Every indicator is tagged with valueType:
 *      OBSERVED | CALCULATED_INDICATOR | ESTIMATED | MODEL_DERIVED
 *  - Every indicator documents its exact formula & assumptions.
 *  - Never claims volumetric recharge without verified hydrogeological parameters
 *    (specific yield Sy, effective aquifer area A).
 *  - Never invents GEC-2015 extraction stage percentage; uses only verified
 *    annual extractable resource and annual groundwater extraction records.
 */

export const VALUE_TYPES = {
  OBSERVED: "OBSERVED",
  CALCULATED_INDICATOR: "CALCULATED_INDICATOR",
  ESTIMATED: "ESTIMATED",
  MODEL_DERIVED: "MODEL_DERIVED",
};

/**
 * Official CGWB GEC-2015 categorization based on Stage of Groundwater Extraction (%).
 */
export function classifyCgwbExtractionStage(stagePct) {
  if (stagePct === null || stagePct === undefined || !Number.isFinite(Number(stagePct))) {
    return "UNASSESSED_VERIFIED_INPUTS_REQUIRED";
  }
  const s = Number(stagePct);
  if (s <= 70) return "Safe";
  if (s <= 90) return "Semi-Critical";
  if (s <= 100) return "Critical";
  return "Over-Exploited";
}

function pearsonR(xs, ys) {
  if (!xs || !ys || xs.length !== ys.length || xs.length < 5) return null;
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  if (dx2 === 0 || dy2 === 0) return null;
  return roundTo(num / Math.sqrt(dx2 * dy2), 3);
}

/**
 * Computes rainfall-to-groundwater-level cross-correlation at lags [0, 1, 3, 7, 14, 30] days.
 */
function computeRainfallLagAnalysis(dailySeries, weatherDaily) {
  const lags = [0, 1, 3, 7, 14, 30];
  if (!dailySeries || dailySeries.length < 6 || !weatherDaily || weatherDaily.length < 6) {
    return {
      supported: false,
      valueType: VALUE_TYPES.CALCULATED_INDICATOR,
      formula: "Pearson r(Rainfall[t - lag], DeltaLevel[t]) for lag in {0, 1, 3, 7, 14, 30} days",
      lags: lags.map((lagDays) => ({ lagDays, correlationR: null, samplePairs: 0 })),
      optimalLagDays: null,
      peakCorrelationR: null,
      note: "Insufficient overlapping observed rainfall and groundwater dates for lag correlation.",
    };
  }

  const rainByDate = new Map(
    weatherDaily
      .filter((d) => !d.isForecast && d.rainfallMm !== null)
      .map((d) => [d.date, Number(d.rainfallMm)])
  );

  const lagResults = [];
  for (const lagDays of lags) {
    const xs = [];
    const ys = [];
    for (let i = 1; i < dailySeries.length; i += 1) {
      const currDateMs = Date.parse(`${dailySeries[i].date}T00:00:00.000Z`);
      if (Number.isNaN(currDateMs)) continue;
      const laggedDate = new Date(currDateMs - lagDays * 86400 * 1000).toISOString().slice(0, 10);
      const rain = rainByDate.get(laggedDate);
      if (rain !== undefined) {
        xs.push(rain);
        ys.push(dailySeries[i].value - dailySeries[i - 1].value);
      }
    }
    lagResults.push({
      lagDays,
      correlationR: pearsonR(xs, ys),
      samplePairs: xs.length,
    });
  }

  const validLags = lagResults.filter((l) => l.correlationR !== null);
  let best = null;
  for (const l of validLags) {
    if (!best || Math.abs(l.correlationR) > Math.abs(best.correlationR)) {
      best = l;
    }
  }

  return {
    supported: validLags.length > 0,
    valueType: VALUE_TYPES.CALCULATED_INDICATOR,
    formula: "Pearson r(Rainfall[t - lag], DeltaLevel[t]) for lag in {0, 1, 3, 7, 14, 30} days",
    lags: lagResults,
    optimalLagDays: best ? best.lagDays : null,
    peakCorrelationR: best ? best.correlationR : null,
    note:
      validLags.length > 0
        ? `Lag analysis computed over overlapping Open-Meteo rainfall & DWLR observations (peak |r|=${Math.abs(best.correlationR)} at ${best.lagDays}-day lag).`
        : "Fewer than 5 overlapping rainfall-groundwater date pairs available for lag correlation.",
  };
}

/**
 * Loads verified GEC-2015 extraction assessments from Supabase:
 * tries `extraction_assessments` first, falls back to `analytics_results` records
 * with `risk_level = 'EXTRACTION_ASSESSMENT'` so verified inputs persist even before
 * optional DDL migration is applied.
 */
export async function listVerifiedExtractionAssessments() {
  if (!supabase) return { source: "unavailable", records: [] };

  const { data: dedicated, error: dedErr } = await supabase
    .from("extraction_assessments")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  if (!dedErr && Array.isArray(dedicated)) {
    return {
      source: "supabase:public.extraction_assessments",
      records: dedicated.map((r) => ({
        id: r.id,
        tehsil: r.tehsil,
        stationId: r.station_id,
        assessmentYear: r.assessment_year,
        annualExtractableResourceHam: Number(r.annual_extractable_resource_ham),
        annualGroundwaterExtractionHam: Number(r.annual_groundwater_extraction_ham),
        irrigationExtractionHam: r.irrigation_extraction_ham !== null ? Number(r.irrigation_extraction_ham) : null,
        domesticIndustrialExtractionHam:
          r.domestic_industrial_extraction_ham !== null ? Number(r.domestic_industrial_extraction_ham) : null,
        extractionStagePct: Number(r.extraction_stage_pct),
        cgwbCategory: r.cgwb_category,
        sourceReference: r.source_reference,
        createdAt: r.created_at,
      })),
    };
  }

  // Fallback to analytics_results metadata store (already exists in foundation_migration.sql)
  const { data: fallbackRows } = await supabase
    .from("analytics_results")
    .select("*")
    .eq("risk_level", "EXTRACTION_ASSESSMENT")
    .order("computed_at", { ascending: false })
    .limit(200);

  const records = (fallbackRows || []).map((r) => {
    const m = r.metadata || {};
    return {
      id: r.id,
      tehsil: m.tehsil || "Nagpur",
      stationId: r.station_id,
      assessmentYear: m.assessmentYear || "Unknown",
      annualExtractableResourceHam: Number(m.annualExtractableResourceHam),
      annualGroundwaterExtractionHam: Number(m.annualGroundwaterExtractionHam),
      irrigationExtractionHam: m.irrigationExtractionHam ?? null,
      domesticIndustrialExtractionHam: m.domesticIndustrialExtractionHam ?? null,
      extractionStagePct: Number(m.extractionStagePct),
      cgwbCategory: m.cgwbCategory || classifyCgwbExtractionStage(m.extractionStagePct),
      sourceReference: m.sourceReference || "Verified Agency Submission",
      createdAt: r.computed_at,
    };
  });

  return {
    source: "supabase:public.analytics_results(extraction_assessment)",
    records,
  };
}

/**
 * Records a verified GEC-2015 extraction assessment (annual extractable resource & extraction in HAM).
 */
export async function recordVerifiedExtractionAssessment({
  tehsil,
  stationId = null,
  assessmentYear,
  annualExtractableResourceHam,
  annualGroundwaterExtractionHam,
  irrigationExtractionHam = null,
  domesticIndustrialExtractionHam = null,
  sourceReference,
  actorUserId = null,
}) {
  const resource = Number(annualExtractableResourceHam);
  const extraction = Number(annualGroundwaterExtractionHam);
  if (!tehsil || !assessmentYear || !sourceReference) {
    throw new Error("tehsil, assessmentYear, and sourceReference are required.");
  }
  if (!Number.isFinite(resource) || resource <= 0) {
    throw new Error("annualExtractableResourceHam must be a positive number (HAM).");
  }
  if (!Number.isFinite(extraction) || extraction < 0) {
    throw new Error("annualGroundwaterExtractionHam must be a non-negative number (HAM).");
  }

  const stagePct = roundTo((extraction / resource) * 100, 2);
  const cgwbCategory = classifyCgwbExtractionStage(stagePct);

  // Try dedicated table first
  const { data: dedicated, error: dedErr } = await supabase
    .from("extraction_assessments")
    .upsert(
      {
        tehsil: String(tehsil).trim(),
        station_id: stationId || null,
        assessment_year: String(assessmentYear).trim(),
        annual_extractable_resource_ham: resource,
        annual_groundwater_extraction_ham: extraction,
        irrigation_extraction_ham:
          irrigationExtractionHam !== null && irrigationExtractionHam !== ""
            ? Number(irrigationExtractionHam)
            : null,
        domestic_industrial_extraction_ham:
          domesticIndustrialExtractionHam !== null && domesticIndustrialExtractionHam !== ""
            ? Number(domesticIndustrialExtractionHam)
            : null,
        cgwb_category: cgwbCategory,
        source_reference: String(sourceReference).trim(),
        verified_by: actorUserId,
      },
      { onConflict: "tehsil,assessment_year" }
    )
    .select()
    .single();

  if (!dedErr && dedicated) {
    return {
      persistedTo: "public.extraction_assessments",
      record: {
        id: dedicated.id,
        tehsil: dedicated.tehsil,
        stationId: dedicated.station_id,
        assessmentYear: dedicated.assessment_year,
        annualExtractableResourceHam: Number(dedicated.annual_extractable_resource_ham),
        annualGroundwaterExtractionHam: Number(dedicated.annual_groundwater_extraction_ham),
        extractionStagePct: Number(dedicated.extraction_stage_pct),
        cgwbCategory: dedicated.cgwb_category,
        sourceReference: dedicated.source_reference,
      },
    };
  }

  // Fallback to analytics_results (needs a valid station_id FK)
  let resolvedStationId = stationId;
  if (!resolvedStationId) {
    const { data: st } = await supabase.from("stations").select("id").limit(1).maybeSingle();
    resolvedStationId = st?.id || "DWLR-NGP-01";
  }

  const payloadMeta = {
    recordType: "GEC_2015_EXTRACTION_ASSESSMENT",
    tehsil: String(tehsil).trim(),
    assessmentYear: String(assessmentYear).trim(),
    annualExtractableResourceHam: resource,
    annualGroundwaterExtractionHam: extraction,
    irrigationExtractionHam:
      irrigationExtractionHam !== null && irrigationExtractionHam !== ""
        ? Number(irrigationExtractionHam)
        : null,
    domesticIndustrialExtractionHam:
      domesticIndustrialExtractionHam !== null && domesticIndustrialExtractionHam !== ""
        ? Number(domesticIndustrialExtractionHam)
        : null,
    extractionStagePct: stagePct,
    cgwbCategory,
    sourceReference: String(sourceReference).trim(),
    verifiedBy: actorUserId,
  };

  const { data: fb, error: fbErr } = await supabase
    .from("analytics_results")
    .insert({
      station_id: resolvedStationId,
      risk_score: Math.min(100, stagePct),
      risk_level: "EXTRACTION_ASSESSMENT",
      trend_direction: cgwbCategory,
      data_source_type: DATA_PROVENANCE_TYPES.UPLOADED_DATASET,
      measurement_convention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      metadata: payloadMeta,
    })
    .select()
    .single();

  if (fbErr) throw new Error(fbErr.message);

  return {
    persistedTo: "public.analytics_results",
    record: {
      id: fb.id,
      ...payloadMeta,
      stationId: resolvedStationId,
    },
  };
}

/**
 * Computes full Module 2 Recharge & Extraction Analytics for a single station.
 */
export async function computeStationRechargeExtraction(stationId) {
  const [intel, extractionBundle] = await Promise.all([
    computeStationIntelligence(stationId),
    listVerifiedExtractionAssessments(),
  ]);
  if (!intel) return null;

  const series = intel.recentSeries || [];
  const weatherDaily = intel.meteorological?.daily || [];

  // Daily Recharge Index (indicator only — NOT volumetric recharge)
  const rainByDate = new Map(
    weatherDaily
      .filter((d) => !d.isForecast && d.rainfallMm !== null)
      .map((d) => [d.date, Number(d.rainfallMm)])
  );
  const dailySeries = [];
  for (let i = 1; i < series.length; i += 1) {
    const prev = series[i - 1];
    const curr = series[i];
    const deltaM = roundTo(curr.value - prev.value, 4);
    const rainMm = rainByDate.get(curr.date) ?? null;
    // Under signed_raw_telemetry (negative depth) or piezometric head, positive deltaM = water rise;
    // under depth_bgl_m, negative deltaM = water rise.
    const isDepthBgl =
      intel.provenance?.seriesMeasurementConvention === MEASUREMENT_CONVENTIONS.DEPTH_BGL_M;
    const recoveryM = isDepthBgl ? -deltaM : deltaM;
    const dailyRechargeIndex = roundTo(
      Math.max(0, Math.min(100, 50 + recoveryM * 40 + (rainMm ? Math.min(20, rainMm * 0.4) : 0))),
      1
    );
    dailySeries.push({
      date: curr.date,
      observedLevelM: curr.value,
      dailyDeltaM: deltaM,
      rainfallMm: rainMm,
      dailyRechargeIndex,
      valueType: VALUE_TYPES.CALCULATED_INDICATOR,
    });
  }

  const latestDailyRechargeIndex =
    dailySeries.length > 0 ? dailySeries.at(-1).dailyRechargeIndex : null;
  const meanDailyRechargeIndex =
    dailySeries.length > 0
      ? roundTo(
          dailySeries.reduce((s, d) => s + d.dailyRechargeIndex, 0) / dailySeries.length,
          1
        )
      : null;

  // Seasonal Recharge Index from pre-monsoon vs monsoon vs post-monsoon averages
  const seasonal = intel.metrics?.seasonalComparison || {};
  const preM = seasonal.preMonsoonAvgM ?? null;
  const monM = seasonal.monsoonAvgM ?? null;
  const postM = seasonal.postMonsoonAvgM ?? null;
  const seasonalFluctuationM =
    preM !== null && postM !== null ? roundTo(Math.abs(postM - preM), 3) : null;
  const seasonalRechargeIndex =
    seasonalFluctuationM !== null
      ? roundTo(Math.min(100, Math.max(0, seasonalFluctuationM * 25)), 1)
      : null;

  // Rainfall-Groundwater Lag Analysis
  const lagAnalysis = computeRainfallLagAnalysis(series, weatherDaily);

  // Match verified GEC-2015 extraction assessment for this station or tehsil
  const stationTehsilNorm = String(intel.station.tehsil || "").trim().toLowerCase();
  const matchedAssessment =
    extractionBundle.records.find(
      (r) =>
        (r.stationId && r.stationId === intel.station.id) ||
        String(r.tehsil || "").trim().toLowerCase() === stationTehsilNorm
    ) || null;

  const annualizedSlope = intel.metrics?.historicalTrend?.annualizedRateMPerYear ?? 0;
  const slopePerDay =
    intel.metrics?.historicalTrend?.slopePerDayM ?? roundTo(annualizedSlope / 365.25, 5);
  const olsRSquared = intel.metrics?.historicalTrend?.rSquared ?? null;
  const lagZeroPearsonR = intel.metrics?.rainfallCorrelation?.pearsonR ?? null;

  return {
    generatedAt: new Date().toISOString(),
    station: intel.station,
    provenance: intel.provenance,
    indicators: {
      dailyRechargeIndex: {
        latestValue: latestDailyRechargeIndex,
        mean30dValue: meanDailyRechargeIndex,
        unit: "index (0-100)",
        valueType: VALUE_TYPES.CALCULATED_INDICATOR,
        formula: "clamp(0, 100, 50 + 40 * Δh_recovery_m + min(20, 0.4 * Rainfall_mm))",
        assumptions:
          "Normalized relative recharge response index. Does NOT represent volumetric aquifer recharge (HAM/MCM), which requires site-specific Specific Yield (Sy) and recharge area.",
      },
      seasonalRechargeIndex: {
        value: seasonalRechargeIndex,
        seasonalFluctuationM,
        preMonsoonAvgM: preM,
        monsoonAvgM: monM,
        postMonsoonAvgM: postM,
        unit: "index (0-100) / fluctuation (m)",
        valueType: VALUE_TYPES.CALCULATED_INDICATOR,
        formula: "min(100, |PostMonsoon_Mean - PreMonsoon_Mean| * 25)",
        assumptions:
          "Derived from historical pre-monsoon (Mar-May) vs post-monsoon (Oct-Feb) water-level fluctuation.",
      },
      groundwaterSlope: {
        slopePerDayM: slopePerDay,
        slopePerMonthM: roundTo(slopePerDay * 30, 4),
        annualizedRateMPerYear: annualizedSlope,
        rSquared: olsRSquared,
        valueType: VALUE_TYPES.CALCULATED_INDICATOR,
        formula: "Ordinary Least Squares (OLS) linear regression of groundwater level vs elapsed days",
        assumptions: "Computed over all available valid historical + live daily observations.",
      },
      rainfallCorrelation: {
        lagZeroPearsonR,
        lagAnalysis,
        valueType: VALUE_TYPES.CALCULATED_INDICATOR,
      },
      extractionStage: matchedAssessment
        ? {
            available: true,
            extractionStagePct: matchedAssessment.extractionStagePct,
            cgwbCategory: matchedAssessment.cgwbCategory,
            annualExtractableResourceHam: matchedAssessment.annualExtractableResourceHam,
            annualGroundwaterExtractionHam: matchedAssessment.annualGroundwaterExtractionHam,
            assessmentYear: matchedAssessment.assessmentYear,
            sourceReference: matchedAssessment.sourceReference,
            valueType: VALUE_TYPES.CALCULATED_INDICATOR,
            formula: "Stage (%) = (Annual Groundwater Extraction / Annual Extractable Resource) * 100 [CGWB GEC-2015]",
            assumptions: "Calculated strictly from verified CGWB/GSDA GEC-2015 assessment inputs.",
          }
        : {
            available: false,
            extractionStagePct: null,
            cgwbCategory: "UNASSESSED_VERIFIED_INPUTS_REQUIRED",
            valueType: VALUE_TYPES.OBSERVED,
            formula: "Stage (%) = (Annual Groundwater Extraction / Annual Extractable Resource) * 100 [CGWB GEC-2015]",
            assumptions:
              "Verified Annual Extractable Groundwater Resource (HAM) and Annual Extraction (HAM) have not been uploaded for this tehsil. JALRAKSHAK never fabricates extraction percentages.",
          },
      aquiferRiskClassification: {
        riskTier: intel.station.risk,
        stressRatioPct: intel.metrics?.waterStress?.stressRatioPct ?? null,
        observedDepthM: intel.metrics?.currentLevel?.value ?? null,
        moderateThresholdM: intel.metrics?.waterStress?.moderateThresholdM ?? null,
        criticalThresholdM: intel.metrics?.waterStress?.criticalThresholdM ?? null,
        valueType: VALUE_TYPES.CALCULATED_INDICATOR,
        formula: "Stress Ratio (%) = (Observed Depth bgl / Critical Threshold Depth) * 100",
        assumptions: "Uses station operational thresholds and observed water depth.",
      },
    },
    dailyChartSeries: dailySeries.slice(-60),
    seasonalChartData: [
      { season: "Pre-Monsoon (Mar-May)", avgLevelM: preM },
      { season: "Monsoon (Jun-Sep)", avgLevelM: monM },
      { season: "Post-Monsoon (Oct-Feb)", avgLevelM: postM },
    ],
    meteorologicalSummary: intel.meteorological?.summary || null,
  };
}

/**
 * District-level & Tehsil-level Recharge and Extraction aggregation across all stations.
 */
export async function computeDistrictRechargeExtraction() {
  const [stationsRes, extractionBundle, liveMeteo] = await Promise.all([
    supabase.from("stations").select("*").order("id"),
    listVerifiedExtractionAssessments(),
    fetchMeteorologicalContext({ pastDays: 30, forecastDays: 7 }),
  ]);

  if (stationsRes.error) throw new Error(stationsRes.error.message);
  const stations = stationsRes.data || [];

  const assessmentByTehsil = new Map();
  for (const rec of extractionBundle.records) {
    const key = String(rec.tehsil || "").trim().toLowerCase();
    if (!assessmentByTehsil.has(key)) assessmentByTehsil.set(key, rec);
  }

  const tehsilMap = new Map();
  for (const s of stations) {
    const tehsil = s.tehsil || "Nagpur";
    const key = tehsil.trim().toLowerCase();
    if (!tehsilMap.has(key)) {
      const verifiedExt = assessmentByTehsil.get(key) || null;
      tehsilMap.set(key, {
        tehsil,
        stationCount: 0,
        criticalCount: 0,
        moderateCount: 0,
        safeCount: 0,
        depthSum: 0,
        change30dSum: 0,
        extractionStagePct: verifiedExt ? verifiedExt.extractionStagePct : null,
        cgwbCategory: verifiedExt
          ? verifiedExt.cgwbCategory
          : "UNASSESSED_VERIFIED_INPUTS_REQUIRED",
        extractionSource: verifiedExt ? verifiedExt.sourceReference : null,
      });
    }
    const entry = tehsilMap.get(key);
    entry.stationCount += 1;
    entry.depthSum += Number(s.current_level_m || 0);
    entry.change30dSum += Number(s.change_30d_m || 0);
    if (s.risk === "critical") entry.criticalCount += 1;
    else if (s.risk === "moderate") entry.moderateCount += 1;
    else entry.safeCount += 1;
  }

  const tehsilAggregation = [...tehsilMap.values()]
    .map((t) => {
      const avgDepthM = t.stationCount ? roundTo(t.depthSum / t.stationCount, 2) : null;
      const avgChange30dM = t.stationCount ? roundTo(t.change30dSum / t.stationCount, 2) : null;
      // Positive change_30d_m in depth_bgl_m means deeper water table (depletion), negative means recovery
      const rechargeIndex =
        avgChange30dM !== null
          ? roundTo(Math.max(0, Math.min(100, 50 - avgChange30dM * 20)), 1)
          : null;
      return {
        tehsil: t.tehsil,
        stationCount: t.stationCount,
        criticalCount: t.criticalCount,
        moderateCount: t.moderateCount,
        safeCount: t.safeCount,
        avgDepthBglM: avgDepthM,
        avgChange30dM,
        tehsilRechargeIndex: rechargeIndex,
        extractionStagePct: t.extractionStagePct,
        cgwbCategory: t.cgwbCategory,
        extractionSource: t.extractionSource,
      };
    })
    .sort((a, b) => b.criticalCount - a.criticalCount || b.stationCount - a.stationCount);

  return {
    generatedAt: new Date().toISOString(),
    district: "Nagpur",
    totalStations: stations.length,
    verifiedExtractionAssessmentsCount: extractionBundle.records.length,
    extractionSource: extractionBundle.source,
    liveMeteorological: {
      available: liveMeteo.available,
      provenance: liveMeteo.provenance,
      summary: liveMeteo.summary,
    },
    methodology: {
      dailyRechargeIndex: {
        valueType: VALUE_TYPES.CALCULATED_INDICATOR,
        formula: "clamp(0, 100, 50 + 40 * Δh_recovery_m + min(20, 0.4 * Rainfall_mm))",
        note: "Relative indicator — volumetric recharge is NOT claimed without site-specific Specific Yield (Sy) and aquifer area.",
      },
      extractionStagePct: {
        valueType: VALUE_TYPES.CALCULATED_INDICATOR,
        formula: "Stage (%) = (Annual Groundwater Extraction / Annual Extractable Resource) * 100 [CGWB GEC-2015]",
        note: "Only computed where verified CGWB/GSDA resource & extraction records exist; never fabricated.",
      },
    },
    tehsilAggregation,
    verifiedExtractionAssessments: extractionBundle.records,
  };
}

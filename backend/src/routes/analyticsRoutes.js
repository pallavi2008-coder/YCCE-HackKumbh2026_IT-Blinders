import { Router } from "express";
import {
  DATA_PROVENANCE_TYPES,
  MEASUREMENT_CONVENTIONS,
  PERMISSIONS,
} from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import {
  getAnalyticsOverview,
  getAnalyticsStationDetail,
  getAnalyticsStations,
  syncAnalyticsToSupabase,
} from "../services/analyticsDatabaseService.js";
import { runExternalIndiaWrisIngestion } from "../services/dwlrIngestionService.js";
import {
  computeSpatialRiskAggregation,
  computeStationIntelligence,
  getDataSourcesHealth,
} from "../services/groundwaterIntelligenceService.js";
import { getHydrometAdaptersSummary } from "../services/hydrometAdaptersService.js";
import {
  computeDistrictRechargeExtraction,
  computeStationRechargeExtraction,
  recordVerifiedExtractionAssessment,
} from "../services/rechargeExtractionService.js";
import { recordAuditLog } from "../services/auditService.js";

const router = Router();

/** GET /api/analytics/hydromet-adapters — Hydrometeorological & geospatial integration adapter registry */
router.get(
  "/hydromet-adapters",
  requireAuth,
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  async (req, res) => {
    try {
      const summary = await getHydrometAdaptersSummary({
        latitude: req.query?.lat,
        longitude: req.query?.lng,
      });
      return res.json({ success: true, ...summary });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
);

/** GET /api/analytics/recharge-extraction — District & Tehsil Recharge/Extraction Analytics */
router.get(
  "/recharge-extraction",
  requireAuth,
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  async (_req, res) => {
    try {
      const result = await computeDistrictRechargeExtraction();
      return res.json({ success: true, ...result });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
);

/** GET /api/analytics/recharge-extraction/:stationId — Station Recharge, Lag & Extraction Analytics */
router.get(
  "/recharge-extraction/:stationId",
  requireAuth,
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  async (req, res) => {
    try {
      const result = await computeStationRechargeExtraction(req.params.stationId);
      if (!result) {
        return res.status(404).json({
          success: false,
          message: `Station '${req.params.stationId}' not found.`,
        });
      }
      return res.json({ success: true, ...result });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
);

/** POST /api/analytics/extraction-assessments — Record verified GEC-2015 extraction assessment inputs */
router.post(
  "/extraction-assessments",
  requireAuth,
  requirePermission(PERMISSIONS.TELEMETRY_WRITE),
  async (req, res) => {
    try {
      const result = await recordVerifiedExtractionAssessment({
        ...(req.body || {}),
        actorUserId: req.authUser.id,
      });
      await recordAuditLog({
        req,
        action: "EXTRACTION_ASSESSMENT_RECORDED",
        resourceType: "extraction_assessments",
        resourceId: String(result.record.id || result.record.tehsil),
        statusCode: 201,
        metadata: {
          tehsil: result.record.tehsil,
          extractionStagePct: result.record.extractionStagePct,
          cgwbCategory: result.record.cgwbCategory,
        },
      });
      return res.status(201).json({ success: true, ...result });
    } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }
  }
);

/** GET /api/analytics/sources-health — Live connectivity & freshness of all data sources */
router.get(
  "/sources-health",
  requireAuth,
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  async (_req, res) => {
    try {
      const health = await getDataSourcesHealth();
      return res.json({ success: true, ...health });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
);

/** GET /api/analytics/spatial-risk — Tehsil-level spatial groundwater stress aggregation */
router.get(
  "/spatial-risk",
  requireAuth,
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  async (_req, res) => {
    try {
      const spatial = await computeSpatialRiskAggregation();
      return res.json({ success: true, ...spatial });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
);

/** GET /api/analytics/intelligence/:stationId — Unified station analytics, rainfall correlation & QC */
router.get(
  "/intelligence/:stationId",
  requireAuth,
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  async (req, res) => {
    try {
      const intel = await computeStationIntelligence(req.params.stationId);
      if (!intel) {
        return res.status(404).json({
          success: false,
          message: `Station '${req.params.stationId}' not found.`,
        });
      }
      return res.json({ success: true, ...intel });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
);

function buildProvenance(dataSource) {
  return {
    dataSourceType:
      dataSource === "supabase"
        ? DATA_PROVENANCE_TYPES.LIVE_EXTERNAL
        : DATA_PROVENANCE_TYPES.HISTORICAL_DATASET,
    source: dataSource,
    measurementConvention: MEASUREMENT_CONVENTIONS.SIGNED_RAW_TELEMETRY_M,
    measurementUnit: "m",
    generatedAt: new Date().toISOString(),
  };
}

router.get("/overview", requireAuth, requirePermission(PERMISSIONS.ANALYTICS_READ), async (req, res) => {
  try {
    const topN = Math.min(100, Math.max(1, Number(req.query?.topN) || 15));
    const result = await getAnalyticsOverview(topN);
    res.json({
      success: true,
      provenance: buildProvenance(result.dataSource),
      ...result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to compute analytics overview.",
      error: error.message,
    });
  }
});

router.get("/stations", requireAuth, requirePermission(PERMISSIONS.ANALYTICS_READ), async (req, res) => {
  try {
    const { riskLevel, search } = req.query || {};
    const result = await getAnalyticsStations({ riskLevel, search });
    res.json({
      success: true,
      provenance: buildProvenance(result.dataSource),
      ...result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch analyzed stations.",
      error: error.message,
    });
  }
});

router.get(
  "/stations/:stationName",
  requireAuth,
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  async (req, res) => {
    try {
      const detail = await getAnalyticsStationDetail(req.params.stationName);
      if (!detail) {
        return res.status(404).json({
          success: false,
          message: `Station '${req.params.stationName}' not found.`,
        });
      }
      return res.json({
        success: true,
        provenance: buildProvenance(detail.dataSource),
        ...detail,
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: "Failed to fetch station analytics.",
        error: error.message,
      });
    }
  }
);

router.post("/sync", requireAuth, requirePermission(PERMISSIONS.TELEMETRY_SYNC), async (req, res) => {
  try {
    const result = await syncAnalyticsToSupabase();
    await recordAuditLog({
      req,
      action: "ANALYTICS_SYNCED_TO_DB",
      resourceType: "stations",
      metadata: result,
    });
    res.json({
      success: true,
      message: "Analytics stations synced to Supabase.",
      ...result,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message,
    });
  }
});

router.post(
  "/sync-live",
  requireAuth,
  requirePermission(PERMISSIONS.TELEMETRY_SYNC),
  async (req, res) => {
    try {
      const days = Math.min(180, Math.max(1, Number(req.body?.days || req.query?.days) || 45));
      const result = await runExternalIndiaWrisIngestion({ days });
      await recordAuditLog({
        req,
        action: "INDIA_WRIS_LIVE_SYNC",
        resourceType: "station_readings",
        metadata: result,
      });
      res.json({
        success: true,
        message: "Live India-WRIS readings synced to Supabase.",
        ...result,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message,
      });
    }
  }
);

export default router;

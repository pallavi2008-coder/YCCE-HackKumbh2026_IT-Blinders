import { Router } from "express";
import { supabase } from "../config/supabase.js";
import { DATA_PROVENANCE_TYPES, PERMISSIONS } from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import { getAnalyticsPipelineResult } from "../services/analyticsDatabaseService.js";
import {
  computeDistrictAnomalySummary,
  computeStationIntelligence,
} from "../services/groundwaterIntelligenceService.js";
import { recordAuditLog } from "../services/auditService.js";

const router = Router();

/** GET /api/data-quality/anomalies — District-wide Sensor QC & Depletion vs Sensor Failure summary */
router.get(
  "/anomalies",
  requireAuth,
  requirePermission(PERMISSIONS.DATA_QUALITY_READ),
  async (req, res) => {
    try {
      const limit = Math.min(105, Math.max(1, Number(req.query?.limit) || 30));
      const summary = await computeDistrictAnomalySummary(limit);
      return res.json({ success: true, ...summary });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/data-quality/station/:stationId — Station-level Sensor QC & Fault Discrimination */
router.get(
  "/station/:stationId",
  requireAuth,
  requirePermission(PERMISSIONS.DATA_QUALITY_READ),
  async (req, res) => {
    try {
      const intel = await computeStationIntelligence(req.params.stationId);
      if (!intel) {
        return res.status(404).json({
          success: false,
          message: `Station '${req.params.stationId}' not found.`,
        });
      }
      return res.json({
        success: true,
        station: intel.station,
        provenance: intel.provenance,
        sensorQuality: intel.sensorQuality,
        conditionAssessment: intel.conditionAssessment,
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** POST /api/data-quality/run-qc — Execute Smart QC across stations & persist flags to Supabase */
router.post(
  "/run-qc",
  requireAuth,
  requirePermission(PERMISSIONS.TELEMETRY_WRITE),
  async (req, res) => {
    try {
      const limit = Math.min(105, Math.max(1, Number(req.body?.limit) || 30));
      const summary = await computeDistrictAnomalySummary(limit);
      let persistedCount = 0;

      if (supabase && Array.isArray(summary.stations)) {
        const flagRows = [];
        for (const st of summary.stations) {
          const flags = st.flagCounts || {};
          for (const [flagType, count] of Object.entries(flags)) {
            if (count > 0 && flagType !== "UNCONFIRMED_CONVENTION") {
              flagRows.push({
                station_id: st.stationId,
                reading_at: new Date().toISOString(),
                flag_type: flagType,
                severity:
                  flagType === "INVALID_VALUE" ||
                  flagType === "IMPOSSIBLE_VALUE" ||
                  flagType === "FLATLINE_STUCK"
                    ? "critical"
                    : "warning",
                details: `Smart QC run detected ${count} ${flagType} occurrence(s). QualityScore=${st.qualityScorePct}%, Classification=${st.classification}.`,
                data_source_type: st.dataSourceType || DATA_PROVENANCE_TYPES.HISTORICAL_DATASET,
                resolved: false,
              });
            }
          }
        }
        if (flagRows.length > 0) {
          const { error } = await supabase
            .from("data_quality_flags")
            .insert(flagRows.slice(0, 150));
          if (!error) {
            persistedCount = Math.min(flagRows.length, 150);
          }
        }
      }

      await recordAuditLog({
        req,
        action: "SMART_QC_PIPELINE_EXECUTED",
        resourceType: "data_quality_flags",
        statusCode: 201,
        metadata: {
          stationsEvaluated: summary.evaluatedCount,
          flagsPersisted: persistedCount,
        },
      });

      return res.status(201).json({
        success: true,
        persistedFlagsCount: persistedCount,
        ...summary,
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/data-quality — District and station-level data quality flags & integrity metrics */
router.get("/", requireAuth, requirePermission(PERMISSIONS.DATA_QUALITY_READ), async (_req, res) => {
  try {
    const { dataSource, pipeline } = await getAnalyticsPipelineResult();

    let persistedFlags = [];
    if (supabase) {
      const { data, error } = await supabase
        .from("data_quality_flags")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      if (!error && Array.isArray(data)) {
        persistedFlags = data;
      }
    }

    const stationQuality = pipeline.stationBundles.map((b) => ({
      station: b.analytics.station,
      tehsil: b.analytics.tehsil,
      ...(b.analytics.dataQuality || {}),
      validPct: b.analytics.validPct ?? null,
    }));

    return res.json({
      success: true,
      provenance: {
        dataSourceType:
          dataSource === "supabase"
            ? DATA_PROVENANCE_TYPES.LIVE_EXTERNAL
            : DATA_PROVENANCE_TYPES.HISTORICAL_DATASET,
        source: dataSource,
      },
      summary: pipeline.districtAnalytics.summary,
      stationCount: stationQuality.length,
      stations: stationQuality,
      persistedFlags,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;

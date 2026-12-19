import { Router } from "express";
import { supabase } from "../config/supabase.js";
import {
  DATA_PROVENANCE_TYPES,
  MEASUREMENT_CONVENTIONS,
  PERMISSIONS,
} from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import { recordAuditLog } from "../services/auditService.js";
import {
  getIngestionStatus,
  ingestBatchObservations,
  parseBatchCsv,
} from "../services/dwlrIngestionService.js";
import {
  runSensorQualityControl,
  QC_STATUS,
} from "../../../analytics/data-analytics/src/index.js";

const router = Router();

/** GET /api/telemetry/ingestion-status — Live DWLR ingestion freshness, counts & run history */
router.get(
  "/ingestion-status",
  requireAuth,
  requirePermission(PERMISSIONS.TELEMETRY_READ),
  async (_req, res) => {
    try {
      const status = await getIngestionStatus();
      return res.json({ success: true, ...status });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** POST /api/telemetry/ingest-batch — Validated CSV/JSON upload or explicitly-labelled replay */
router.post(
  "/ingest-batch",
  requireAuth,
  requirePermission(PERMISSIONS.TELEMETRY_WRITE),
  async (req, res) => {
    try {
      const {
        observations = null,
        csvText = null,
        sourceType = DATA_PROVENANCE_TYPES.UPLOADED_DATASET,
        sourceName = "Uploaded DWLR Batch",
        measurementConvention = MEASUREMENT_CONVENTIONS.UNCONFIRMED,
        persistValidToSupabase = false,
      } = req.body || {};

      let parsedObservations = Array.isArray(observations) ? observations : null;
      if (!parsedObservations && csvText) {
        parsedObservations = parseBatchCsv(csvText);
      }
      if (!parsedObservations || parsedObservations.length === 0) {
        return res.status(400).json({
          success: false,
          code: "VALIDATION_ERROR",
          message: "Provide a non-empty 'observations' array or 'csvText' payload.",
        });
      }
      if (parsedObservations.length > 5000) {
        return res.status(400).json({
          success: false,
          code: "BATCH_TOO_LARGE",
          message: "Maximum 5,000 observations per batch ingestion request.",
        });
      }

      const result = await ingestBatchObservations({
        observations: parsedObservations,
        sourceType,
        sourceName,
        measurementConvention,
        persistValidToSupabase,
      });

      await recordAuditLog({
        req,
        action: "TELEMETRY_BATCH_INGESTED",
        resourceType: "station_readings",
        statusCode: 201,
        metadata: {
          runId: result.runId,
          sourceType: result.dataSourceType,
          totalRowsReceived: result.totalRowsReceived,
          persistedRows: result.persistedRows,
        },
      });

      return res.status(201).json({ success: true, ingestion: result });
    } catch (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/telemetry — Paginated DWLR telemetry readings (UTC) */
router.get("/", requireAuth, requirePermission(PERMISSIONS.TELEMETRY_READ), async (req, res) => {
  try {
    const { stationId, from, to, page = 1, limit = 100 } = req.query || {};
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(500, Math.max(1, Number(limit) || 100));
    const offset = (safePage - 1) * safeLimit;

    let query = supabase
      .from("station_readings")
      .select("*", { count: "exact" })
      .order("measured_at", { ascending: false })
      .range(offset, offset + safeLimit - 1);

    if (stationId) query = query.eq("station_id", String(stationId).trim());
    if (from) query = query.gte("measured_at", new Date(String(from)).toISOString());
    if (to) query = query.lte("measured_at", new Date(String(to)).toISOString());

    const { data, count, error } = await query;
    if (error) {
      return res.status(500).json({ success: false, message: error.message });
    }

    const total = count ?? (data || []).length;
    return res.json({
      success: true,
      provenance: {
        dataSourceType: DATA_PROVENANCE_TYPES.LIVE_EXTERNAL,
        source: "supabase:public.station_readings",
        measurementConvention: MEASUREMENT_CONVENTIONS.SIGNED_RAW_TELEMETRY_M,
        measurementUnit: "m",
        timestampsUtc: true,
      },
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
      readings: data || [],
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** POST /api/telemetry — Validated DWLR telemetry ingestion with UTC normalization, real-time QC & deduplication */
router.post("/", requireAuth, requirePermission(PERMISSIONS.TELEMETRY_WRITE), async (req, res) => {
  try {
    const { stationId, measuredAt, levelM, dischargeLps = null } = req.body || {};
    if (!stationId || measuredAt === undefined || levelM === undefined) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_ERROR",
        message: "stationId, measuredAt, and levelM are required.",
      });
    }

    const parsedLevel = Number(levelM);
    if (!Number.isFinite(parsedLevel) || parsedLevel < -200 || parsedLevel > 200) {
      return res.status(400).json({
        success: false,
        code: "INVALID_MEASUREMENT",
        message: "levelM must be a finite number within [-200, 200] meters.",
      });
    }

    const parsedDischarge =
      dischargeLps !== null && dischargeLps !== "" && Number.isFinite(Number(dischargeLps))
        ? Number(Number(dischargeLps).toFixed(3))
        : null;

    const parsedDate = new Date(measuredAt);
    if (Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({
        success: false,
        code: "INVALID_TIMESTAMP",
        message: "measuredAt must be a valid ISO timestamp.",
      });
    }
    const utcIso = parsedDate.toISOString();

    const { data: station } = await supabase
      .from("stations")
      .select("id, current_level_m, measurement_convention")
      .eq("id", String(stationId).trim())
      .maybeSingle();

    if (!station) {
      return res.status(404).json({
        success: false,
        message: `Station '${stationId}' does not exist.`,
      });
    }

    // Fetch recent readings to run real-time Smart QC & anomaly screening on the incoming observation
    const { data: recentRows } = await supabase
      .from("station_readings")
      .select("measured_at, level_m")
      .eq("station_id", station.id)
      .order("measured_at", { ascending: false })
      .limit(20);

    const seriesForQc = [
      ...(recentRows || []).reverse().map((r) => ({
        stationId: station.id,
        timestamp: r.measured_at,
        value: Number(r.level_m),
      })),
      {
        stationId: station.id,
        timestamp: utcIso,
        value: parsedLevel,
        dischargeLps: parsedDischarge,
      },
    ];
    const qcResult = runSensorQualityControl(seriesForQc, {
      stationId: station.id,
      measurementConvention:
        station.measurement_convention || MEASUREMENT_CONVENTIONS.SIGNED_RAW_TELEMETRY_M,
    });
    const incomingQc = qcResult.observations.at(-1) || { status: QC_STATUS.VALID, flags: [] };

    // Fallback single-step jump check when station has < 4 historical rows in station_readings
    const referenceLevel =
      (recentRows || []).length > 0
        ? Number(recentRows[0].level_m)
        : station.current_level_m !== null && station.current_level_m !== undefined
          ? Number(station.current_level_m)
          : null;
    if (
      referenceLevel !== null &&
      Number.isFinite(referenceLevel) &&
      Math.abs(parsedLevel - referenceLevel) >= 2.5 &&
      !incomingQc.flags.includes("SUDDEN_SPIKE") &&
      !incomingQc.flags.includes("SUDDEN_IMPLAUSIBLE_CHANGE")
    ) {
      incomingQc.flags = [...(incomingQc.flags || []), "SUDDEN_IMPLAUSIBLE_CHANGE"];
      incomingQc.status = QC_STATUS.SUSPECT;
    }

    const { data, error } = await supabase
      .from("station_readings")
      .upsert(
        {
          station_id: station.id,
          measured_at: utcIso,
          level_m: Number(parsedLevel.toFixed(2)),
        },
        { onConflict: "station_id,measured_at" }
      )
      .select()
      .single();

    if (error) {
      return res.status(500).json({ success: false, message: error.message });
    }

    // Persist real-time QC anomaly flag without deleting the raw reading
    if (
      incomingQc.status === QC_STATUS.SUSPECT ||
      incomingQc.status === QC_STATUS.INVALID
    ) {
      await supabase.from("data_quality_flags").insert({
        station_id: station.id,
        reading_at: utcIso,
        flag_type: (incomingQc.flags && incomingQc.flags[0]) || incomingQc.status,
        severity: incomingQc.status === QC_STATUS.INVALID ? "critical" : "warning",
        details: `Real-time QC flagged incoming reading (${parsedLevel} m): [${(incomingQc.flags || []).join(", ")}]`,
        data_source_type: DATA_PROVENANCE_TYPES.UPLOADED_DATASET,
        resolved: false,
      });
    }

    await recordAuditLog({
      req,
      action: "TELEMETRY_RECORDED",
      resourceType: "station_readings",
      resourceId: station.id,
      statusCode: 201,
      metadata: {
        measuredAt: utcIso,
        levelM: parsedLevel,
        dischargeLps: parsedDischarge,
        qcStatus: incomingQc.status,
        qcFlags: incomingQc.flags,
      },
    });

    return res.status(201).json({
      success: true,
      reading: {
        ...data,
        discharge_lps: parsedDischarge,
      },
      qcAssessment: {
        status: incomingQc.status,
        flags: incomingQc.flags,
        stationQualityScorePct: qcResult.qualityScorePct,
        cadenceSummary: qcResult.cadenceSummary,
        anomalyDetected:
          incomingQc.status === QC_STATUS.SUSPECT || incomingQc.status === QC_STATUS.INVALID,
      },
      provenance: {
        dataSourceType: DATA_PROVENANCE_TYPES.UPLOADED_DATASET,
        measurementConvention:
          station.measurement_convention || MEASUREMENT_CONVENTIONS.SIGNED_RAW_TELEMETRY_M,
        timestampsUtc: true,
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;

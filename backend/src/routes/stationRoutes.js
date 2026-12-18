import { Router } from "express";
import { supabase } from "../config/supabase.js";
import {
  DATA_PROVENANCE_TYPES,
  MEASUREMENT_CONVENTIONS,
  PERMISSIONS,
  isJurisdictionScopedRole,
} from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import { stationMatchesJurisdiction } from "../services/forecastingDatabaseService.js";
import { recordAuditLog } from "../services/auditService.js";

const router = Router();

/** GET /api/stations — Paginated, filterable, role-scoped monitoring stations */
router.get("/", requireAuth, requirePermission(PERMISSIONS.STATIONS_READ), async (req, res) => {
  try {
    const {
      risk,
      tehsil,
      sensorStatus,
      search,
      page = 1,
      limit = 100,
    } = req.query || {};

    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 100));

    let query = supabase.from("stations").select("*").order("id", { ascending: true });
    if (risk && ["safe", "moderate", "critical"].includes(String(risk).toLowerCase())) {
      query = query.eq("risk", String(risk).toLowerCase());
    }
    if (sensorStatus && ["online", "delayed", "offline"].includes(String(sensorStatus).toLowerCase())) {
      query = query.eq("sensor_status", String(sensorStatus).toLowerCase());
    }
    if (tehsil && String(tehsil).trim() && String(tehsil).toLowerCase() !== "all") {
      query = query.ilike("tehsil", String(tehsil).trim());
    }

    const { data, error } = await query;
    if (error) {
      return res.status(500).json({ success: false, message: error.message });
    }

    let list = data || [];
    if (isJurisdictionScopedRole(req.authRole)) {
      list = list.filter((s) => stationMatchesJurisdiction(s, req.officerJurisdictions));
    }

    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      list = list.filter(
        (s) =>
          String(s.id || "").toLowerCase().includes(q) ||
          String(s.name || "").toLowerCase().includes(q) ||
          String(s.tehsil || "").toLowerCase().includes(q) ||
          String(s.location || "").toLowerCase().includes(q)
      );
    }

    const total = list.length;
    const start = (safePage - 1) * safeLimit;
    const paginated = list.slice(start, start + safeLimit);

    return res.json({
      success: true,
      provenance: {
        dataSourceType: DATA_PROVENANCE_TYPES.LIVE_EXTERNAL,
        source: "supabase:public.stations",
        measurementUnit: "m",
        defaultConvention: MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
      },
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
      stations: paginated,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** GET /api/stations/:id — Single station detail + latest telemetry + alerts */
router.get("/:id", requireAuth, requirePermission(PERMISSIONS.STATIONS_READ), async (req, res) => {
  try {
    const stationId = req.params.id;
    const { data: station, error } = await supabase
      .from("stations")
      .select("*")
      .eq("id", stationId)
      .maybeSingle();

    if (error) return res.status(500).json({ success: false, message: error.message });
    if (!station) {
      return res.status(404).json({ success: false, message: `Station '${stationId}' not found.` });
    }

    if (
      isJurisdictionScopedRole(req.authRole) &&
      !stationMatchesJurisdiction(station, req.officerJurisdictions)
    ) {
      return res.status(403).json({
        success: false,
        code: "JURISDICTION_DENIED",
        message: "This station is outside your assigned jurisdiction.",
      });
    }

    const [readingsRes, alertsRes] = await Promise.all([
      supabase
        .from("station_readings")
        .select("*")
        .eq("station_id", stationId)
        .order("measured_at", { ascending: false })
        .limit(90),
      supabase
        .from("alerts")
        .select("*")
        .eq("station_id", stationId)
        .order("detected_at", { ascending: false })
        .limit(20),
    ]);

    return res.json({
      success: true,
      provenance: {
        dataSourceType: station.data_source_type || DATA_PROVENANCE_TYPES.LIVE_EXTERNAL,
        measurementConvention:
          station.measurement_convention || MEASUREMENT_CONVENTIONS.DEPTH_BGL_M,
        measurementUnit: station.measurement_unit || "m",
      },
      station,
      recentReadings: (readingsRes.data || []).reverse(),
      alerts: alertsRes.data || [],
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** PATCH /api/stations/:id — Update station thresholds or operational status */
router.patch("/:id", requireAuth, requirePermission(PERMISSIONS.STATIONS_WRITE), async (req, res) => {
  try {
    const stationId = req.params.id;
    const {
      moderateThresholdM,
      criticalThresholdM,
      sensorStatus,
      measurementConvention,
    } = req.body || {};

    const updates = { updated_at: new Date().toISOString() };
    if (moderateThresholdM !== undefined) {
      const val = Number(moderateThresholdM);
      if (!Number.isFinite(val) || val <= 0) {
        return res.status(400).json({ success: false, message: "moderateThresholdM must be a positive number." });
      }
      updates.moderate_threshold_m = val;
    }
    if (criticalThresholdM !== undefined) {
      const val = Number(criticalThresholdM);
      if (!Number.isFinite(val) || val <= 0) {
        return res.status(400).json({ success: false, message: "criticalThresholdM must be a positive number." });
      }
      updates.critical_threshold_m = val;
    }
    if (sensorStatus !== undefined) {
      if (!["online", "delayed", "offline"].includes(sensorStatus)) {
        return res.status(400).json({ success: false, message: "Invalid sensorStatus." });
      }
      updates.sensor_status = sensorStatus;
    }
    if (measurementConvention !== undefined) {
      if (!Object.values(MEASUREMENT_CONVENTIONS).includes(measurementConvention)) {
        return res.status(400).json({ success: false, message: "Invalid measurementConvention." });
      }
      updates.measurement_convention = measurementConvention;
    }

    const { data, error } = await supabase
      .from("stations")
      .update(updates)
      .eq("id", stationId)
      .select()
      .maybeSingle();

    if (error) return res.status(500).json({ success: false, message: error.message });
    if (!data) return res.status(404).json({ success: false, message: `Station '${stationId}' not found.` });

    await recordAuditLog({
      req,
      action: "STATION_UPDATED",
      resourceType: "station",
      resourceId: stationId,
      metadata: { updates },
    });

    return res.json({ success: true, station: data });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;

import { Router } from "express";
import { supabase } from "../config/supabase.js";
import { PERMISSIONS, isJurisdictionScopedRole } from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import { stationMatchesJurisdiction } from "../services/forecastingDatabaseService.js";
import { recordAuditLog } from "../services/auditService.js";
import { getDistrictEarlyWarnings } from "../services/crisisDecisionDatabaseService.js";
import {
  getBhashiniStatus,
  translateAlertText,
} from "../services/translationService.js";

const router = Router();
const ALLOWED_SEVERITIES = new Set(["safe", "moderate", "critical"]);
const ALLOWED_STATUSES = new Set(["Active", "Acknowledged", "Resolved"]);

/** GET /api/alerts/languages — Supported multilingual alert languages & Bhashini adapter status */
router.get(
  "/languages",
  requireAuth,
  requirePermission(PERMISSIONS.ALERTS_READ),
  (_req, res) => {
    return res.json({ success: true, ...getBhashiniStatus() });
  }
);

/** POST /api/alerts/translate — Translate alert text via Bhashini adapter or offline verified fallback */
router.post(
  "/translate",
  requireAuth,
  requirePermission(PERMISSIONS.ALERTS_READ),
  async (req, res) => {
    try {
      const { text, targetLanguage = "en", severity = "moderate" } = req.body || {};
      if (!text || !String(text).trim()) {
        return res.status(400).json({ success: false, message: "text is required." });
      }
      const result = await translateAlertText({ text, targetLanguage, severity });
      return res.json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/alerts/early-warnings?horizon=30 — Predictive early warnings separating Sensor QC vs Aquifer Depletion */
router.get(
  "/early-warnings",
  requireAuth,
  requirePermission(PERMISSIONS.ALERTS_READ),
  async (req, res) => {
    try {
      const horizonDays = Number(req.query?.horizon) || 30;
      const limit = Math.min(105, Math.max(5, Number(req.query?.limit) || 25));
      const result = await getDistrictEarlyWarnings({
        horizonDays,
        limit,
        jurisdictions: req.officerJurisdictions,
        scoped: isJurisdictionScopedRole(req.authRole),
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/alerts — Role-scoped groundwater crisis alerts with filtering & pagination */
router.get("/", requireAuth, requirePermission(PERMISSIONS.ALERTS_READ), async (req, res) => {
  try {
    const { severity, status, stationId, page = 1, limit = 100 } = req.query || {};
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 100));

    let query = supabase.from("alerts").select("*").order("detected_at", { ascending: false });
    if (severity && ALLOWED_SEVERITIES.has(String(severity).toLowerCase())) {
      query = query.eq("severity", String(severity).toLowerCase());
    }
    if (status && ALLOWED_STATUSES.has(String(status))) {
      query = query.eq("status", String(status));
    }
    if (stationId) {
      query = query.eq("station_id", String(stationId).trim());
    }

    const { data, error } = await query;
    if (error) return res.status(500).json({ success: false, message: error.message });

    let list = data || [];
    if (isJurisdictionScopedRole(req.authRole)) {
      const { data: stations } = await supabase.from("stations").select("id, name, tehsil, location");
      const allowedStationIds = new Set(
        (stations || [])
          .filter((s) => stationMatchesJurisdiction(s, req.officerJurisdictions))
          .map((s) => s.id)
      );
      list = list.filter((a) => allowedStationIds.has(a.station_id));
    }

    const total = list.length;
    const start = (safePage - 1) * safeLimit;
    const paginated = list.slice(start, start + safeLimit);

    return res.json({
      success: true,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
      alerts: paginated,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** POST /api/alerts — Create a new groundwater crisis alert */
router.post("/", requireAuth, requirePermission(PERMISSIONS.ALERTS_MANAGE), async (req, res) => {
  try {
    const {
      stationId,
      severity = "moderate",
      title,
      description,
      evidence = null,
      recommendedResponse = null,
    } = req.body || {};

    if (!stationId || !title || !description) {
      return res.status(400).json({
        success: false,
        message: "stationId, title, and description are required.",
      });
    }
    if (!ALLOWED_SEVERITIES.has(String(severity).toLowerCase())) {
      return res.status(400).json({ success: false, message: "Invalid severity value." });
    }

    const { data: station } = await supabase
      .from("stations")
      .select("id, name, location")
      .eq("id", String(stationId).trim())
      .maybeSingle();

    if (!station) {
      return res.status(404).json({ success: false, message: `Station '${stationId}' not found.` });
    }

    const alertId = `ALT-NGP-${Date.now().toString().slice(-5)}`;
    const now = new Date().toISOString();

    const { data: created, error } = await supabase
      .from("alerts")
      .insert({
        id: alertId,
        station_id: station.id,
        station_name: station.name,
        location: station.location,
        severity: String(severity).toLowerCase(),
        status: "Active",
        detected_at: now,
        title: String(title).trim(),
        description: String(description).trim(),
        evidence: evidence ? String(evidence).trim() : null,
        recommended_response: recommendedResponse ? String(recommendedResponse).trim() : null,
      })
      .select()
      .single();

    if (error) return res.status(500).json({ success: false, message: error.message });

    await recordAuditLog({
      req,
      action: "ALERT_CREATED",
      resourceType: "alert",
      resourceId: alertId,
      statusCode: 201,
      metadata: { stationId: station.id, severity },
    });

    return res.status(201).json({ success: true, alert: created });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** PATCH /api/alerts/:id — Update alert status (Acknowledge / Resolve / Reopen) */
router.patch("/:id", requireAuth, requirePermission(PERMISSIONS.ALERTS_MANAGE), async (req, res) => {
  try {
    const alertId = req.params.id;
    const { status } = req.body || {};

    if (!status || !ALLOWED_STATUSES.has(status)) {
      return res.status(400).json({
        success: false,
        message: "status must be one of: Active, Acknowledged, Resolved.",
      });
    }

    const updates = {
      status,
      resolved_at: status === "Resolved" ? new Date().toISOString() : null,
    };

    const { data, error } = await supabase
      .from("alerts")
      .update(updates)
      .eq("id", alertId)
      .select()
      .maybeSingle();

    if (error) return res.status(500).json({ success: false, message: error.message });
    if (!data) return res.status(404).json({ success: false, message: `Alert '${alertId}' not found.` });

    await recordAuditLog({
      req,
      action: "ALERT_STATUS_UPDATED",
      resourceType: "alert",
      resourceId: alertId,
      metadata: { status },
    });

    return res.json({ success: true, alert: data });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;

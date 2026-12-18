import { Router } from "express";
import { supabase } from "../config/supabase.js";
import {
  DATA_PROVENANCE_TYPES,
  PERMISSIONS,
  isJurisdictionScopedRole,
} from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import { stationMatchesJurisdiction } from "../services/forecastingDatabaseService.js";
import { recordAuditLog } from "../services/auditService.js";

const router = Router();

function toCsv(rows) {
  if (!rows || rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const escapeCell = (val) => {
    const str = val === null || val === undefined ? "" : String(val);
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  return [
    headers.join(","),
    ...rows.map((r) => headers.map((h) => escapeCell(r[h])).join(",")),
  ].join("\n");
}

/** GET /api/exports/stations?format=csv|json — Research & governance station export */
router.get(
  "/stations",
  requireAuth,
  requirePermission(PERMISSIONS.EXPORTS_READ),
  async (req, res) => {
    try {
      const format = String(req.query?.format || "json").toLowerCase();
      const { risk } = req.query || {};

      let query = supabase.from("stations").select("*").order("id");
      if (risk && ["safe", "moderate", "critical"].includes(String(risk).toLowerCase())) {
        query = query.eq("risk", String(risk).toLowerCase());
      }

      const { data, error } = await query;
      if (error) return res.status(500).json({ success: false, message: error.message });

      let list = data || [];
      if (isJurisdictionScopedRole(req.authRole)) {
        list = list.filter((s) => stationMatchesJurisdiction(s, req.officerJurisdictions));
      }

      await recordAuditLog({
        req,
        action: "DATASET_EXPORTED",
        resourceType: "stations",
        metadata: { format, rowCount: list.length, riskFilter: risk || "all" },
      });

      if (format === "csv") {
        const csvRows = list.map((s) => ({
          station_id: s.id,
          name: s.name,
          tehsil: s.tehsil,
          location: s.location,
          latitude: s.lat,
          longitude: s.lng,
          current_level_m: s.current_level_m,
          change_30d_m: s.change_30d_m,
          risk: s.risk,
          trend: s.trend,
          sensor_status: s.sensor_status,
          reliability_pct: s.reliability_pct,
          last_measurement_utc: s.last_measurement,
          data_source_type: s.data_source_type || DATA_PROVENANCE_TYPES.LIVE_EXTERNAL,
        }));
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="jalrakshak-stations-${new Date().toISOString().slice(0, 10)}.csv"`
        );
        return res.send(toCsv(csvRows));
      }

      return res.json({
        success: true,
        exportedAt: new Date().toISOString(),
        exportedBy: req.authUser.email,
        role: req.authRole,
        provenance: {
          dataSourceType: DATA_PROVENANCE_TYPES.LIVE_EXTERNAL,
          source: "supabase:public.stations",
        },
        count: list.length,
        stations: list,
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/exports/alerts?format=csv|json — Alerts export */
router.get(
  "/alerts",
  requireAuth,
  requirePermission(PERMISSIONS.EXPORTS_READ),
  async (req, res) => {
    try {
      const format = String(req.query?.format || "json").toLowerCase();
      const { data, error } = await supabase
        .from("alerts")
        .select("*")
        .order("detected_at", { ascending: false });

      if (error) return res.status(500).json({ success: false, message: error.message });

      const list = data || [];
      if (format === "csv") {
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="jalrakshak-alerts-${new Date().toISOString().slice(0, 10)}.csv"`
        );
        return res.send(toCsv(list));
      }

      return res.json({
        success: true,
        exportedAt: new Date().toISOString(),
        count: list.length,
        alerts: list,
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

export default router;

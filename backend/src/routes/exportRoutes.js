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
import { buildPdfReport } from "../services/pdfExportService.js";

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
      const { risk, tehsil } = req.query || {};

      let query = supabase.from("stations").select("*").order("id");
      if (risk && ["safe", "moderate", "critical"].includes(String(risk).toLowerCase())) {
        query = query.eq("risk", String(risk).toLowerCase());
      }
      if (tehsil && tehsil !== "all") {
        query = query.ilike("tehsil", `%${String(tehsil).trim()}%`);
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
        metadata: { format, rowCount: list.length, riskFilter: risk || "all", tehsilFilter: tehsil || "all" },
      });

      if (format === "pdf") {
        const pdfBuf = buildPdfReport({
          title: "JALRAKSHAK — DWLR Groundwater Station Registry Export",
          subtitle: "Verified Database Snapshot (Nagpur District)",
          metadata: {
            "Exported By": `${req.authUser.email} (${req.authRole})`,
            "Risk Filter": risk || "all",
            "Tehsil Filter": tehsil || "all",
            "Total Records": list.length,
          },
          sections: [
            {
              heading: "Summary Breakdown",
              summary: `Critical: ${list.filter((s) => s.risk === "critical").length} | Moderate: ${list.filter((s) => s.risk === "moderate").length} | Safe: ${list.filter((s) => s.risk === "safe").length}`,
            },
            {
              heading: "Station Records",
              rows: list.map(
                (s) =>
                  `${s.id} | ${s.name} (${s.tehsil || "Nagpur"}) | Depth: ${s.current_level_m ?? "N/A"} m | 30d: ${s.change_30d_m ?? "N/A"} m | Risk: ${String(s.risk || "").toUpperCase()} | Status: ${s.sensor_status || "Unknown"}`
              ),
            },
          ],
        });
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="jalrakshak-stations-${new Date().toISOString().slice(0, 10)}.pdf"`
        );
        return res.send(pdfBuf);
      }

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
      if (format === "pdf") {
        const pdfBuf = buildPdfReport({
          title: "JALRAKSHAK — Groundwater Crisis Alerts Export",
          subtitle: "Active, Acknowledged, and Resolved Incident Registry",
          metadata: {
            "Exported By": `${req.authUser.email} (${req.authRole})`,
            "Total Alerts": list.length,
          },
          sections: [
            {
              heading: "Alert Records",
              rows: list.map(
                (a) =>
                  `[${a.id}] ${String(a.severity || "").toUpperCase()} | ${a.status} | ${a.station_name} (${a.station_id}) | ${a.title} | Detected: ${a.detected_at || "N/A"}`
              ),
            },
          ],
        });
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="jalrakshak-alerts-${new Date().toISOString().slice(0, 10)}.pdf"`
        );
        return res.send(pdfBuf);
      }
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

/** GET /api/exports/report?format=pdf — Comprehensive Executive Groundwater Intelligence PDF Report */
router.get(
  "/report",
  requireAuth,
  requirePermission(PERMISSIONS.EXPORTS_READ),
  async (req, res) => {
    try {
      const { risk, tehsil } = req.query || {};
      let stQuery = supabase.from("stations").select("*").order("id");
      if (risk && ["safe", "moderate", "critical"].includes(String(risk).toLowerCase())) {
        stQuery = stQuery.eq("risk", String(risk).toLowerCase());
      }
      if (tehsil && tehsil !== "all") {
        stQuery = stQuery.ilike("tehsil", `%${String(tehsil).trim()}%`);
      }

      const [stationsRes, alertsRes, decisionsRes, dqRes] = await Promise.all([
        stQuery,
        supabase.from("alerts").select("*").order("detected_at", { ascending: false }).limit(50),
        supabase.from("decisions").select("*").order("updated_at", { ascending: false }).limit(50),
        supabase.from("data_quality_flags").select("*").order("created_at", { ascending: false }).limit(50),
      ]);

      let stations = stationsRes.data || [];
      if (isJurisdictionScopedRole(req.authRole)) {
        stations = stations.filter((s) => stationMatchesJurisdiction(s, req.officerJurisdictions));
      }
      const alerts = alertsRes.data || [];
      const decisions = decisionsRes.data || [];
      const dqFlags = dqRes.data || [];

      await recordAuditLog({
        req,
        action: "EXECUTIVE_PDF_REPORT_EXPORTED",
        resourceType: "report",
        metadata: {
          stationsCount: stations.length,
          alertsCount: alerts.length,
          decisionsCount: decisions.length,
          riskFilter: risk || "all",
          tehsilFilter: tehsil || "all",
        },
      });

      const pdfBuf = buildPdfReport({
        title: "JALRAKSHAK — Executive Groundwater Intelligence Report",
        subtitle: "Smart QC, Recharge & Extraction, Forecasting, and Crisis Decision Governance",
        metadata: {
          "Exported By": `${req.authUser.email} (${req.authRole})`,
          "Filters": `risk=${risk || "all"}, tehsil=${tehsil || "all"}`,
          "Stations Included": stations.length,
          "Active Alerts": alerts.filter((a) => a.status !== "Resolved").length,
          "Tracked Decisions": decisions.length,
          "Persisted QC Flags": dqFlags.length,
        },
        sections: [
          {
            heading: "1. District Groundwater Risk Overview",
            summary: `Total Stations: ${stations.length} | Critical: ${stations.filter((s) => s.risk === "critical").length} | Moderate: ${stations.filter((s) => s.risk === "moderate").length} | Safe: ${stations.filter((s) => s.risk === "safe").length}`,
          },
          {
            heading: "2. Active & Recent Crisis Alerts",
            rows:
              alerts.length > 0
                ? alerts.slice(0, 15).map(
                    (a) =>
                      `[${a.id}] ${String(a.severity).toUpperCase()} (${a.status}) - ${a.station_name}: ${a.title}`
                  )
                : ["No alerts currently recorded in database."],
          },
          {
            heading: "3. Crisis Decisions & Field Implementation Status",
            rows:
              decisions.length > 0
                ? decisions.slice(0, 15).map(
                    (d) =>
                      `[${d.id}] ${d.status} | ${d.priority} | ${d.affected_location} | Officer: ${d.assigned_officer || "Unassigned"} | ${d.recommended_action}`
                  )
                : ["No decisions currently recorded in database."],
          },
          {
            heading: "4. Top Filtered DWLR Stations",
            rows: stations.slice(0, 35).map(
              (s) =>
                `${s.id} | ${s.name} (${s.tehsil || "Nagpur"}) | Depth: ${s.current_level_m ?? "N/A"} m | Risk: ${String(s.risk || "").toUpperCase()} | Reliability: ${s.reliability_pct ?? "N/A"}%`
            ),
          },
        ],
      });

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="jalrakshak-executive-report-${new Date().toISOString().slice(0, 10)}.pdf"`
      );
      return res.send(pdfBuf);
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

export default router;

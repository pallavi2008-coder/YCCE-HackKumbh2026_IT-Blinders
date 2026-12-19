import { Router } from "express";
import { supabase } from "../config/supabase.js";
import { PERMISSIONS } from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import { recordAuditLog } from "../services/auditService.js";
import { retrieveGroundedPolicies } from "../services/knowledgeBaseService.js";

const router = Router();
const VALID_CATEGORIES = new Set([
  "Advisory",
  "Extraction Regulation",
  "Recharge Mandate",
  "Crisis Brief",
  "Research Note",
]);
const VALID_STATUSES = new Set(["Draft", "Active", "Archived"]);

function isMissingTableError(error) {
  const msg = String(error?.message || "").toLowerCase();
  return msg.includes("policy_documents") && (msg.includes("does not exist") || msg.includes("could not find"));
}

/** GET /api/policy/summary — Regional groundwater summary for Policymakers & District Leadership */
router.get(
  "/summary",
  requireAuth,
  requirePermission(PERMISSIONS.POLICY_READ),
  async (_req, res) => {
    try {
      const [stationsRes, alertsRes, decisionsRes] = await Promise.all([
        supabase.from("stations").select("id, tehsil, risk, current_level_m, change_30d_m, sensor_status"),
        supabase.from("alerts").select("id, severity, status"),
        supabase.from("decisions").select("id, status, priority, affected_location"),
      ]);

      const stations = stationsRes.data || [];
      const alerts = alertsRes.data || [];
      const decisions = decisionsRes.data || [];

      const byTehsil = new Map();
      for (const s of stations) {
        const key = s.tehsil || "Unspecified";
        if (!byTehsil.has(key)) {
          byTehsil.set(key, {
            tehsil: key,
            totalStations: 0,
            critical: 0,
            moderate: 0,
            safe: 0,
            levelSum: 0,
          });
        }
        const entry = byTehsil.get(key);
        entry.totalStations += 1;
        entry.levelSum += Number(s.current_level_m || 0);
        if (s.risk === "critical") entry.critical += 1;
        else if (s.risk === "moderate") entry.moderate += 1;
        else entry.safe += 1;
      }

      const tehsilSummary = [...byTehsil.values()]
        .map((t) => ({
          tehsil: t.tehsil,
          totalStations: t.totalStations,
          critical: t.critical,
          moderate: t.moderate,
          safe: t.safe,
          avgLevelM: t.totalStations ? Number((t.levelSum / t.totalStations).toFixed(2)) : 0,
        }))
        .sort((a, b) => b.critical - a.critical || b.totalStations - a.totalStations);

      return res.json({
        success: true,
        generatedAt: new Date().toISOString(),
        regionalMetrics: {
          totalStations: stations.length,
          criticalStations: stations.filter((s) => s.risk === "critical").length,
          moderateStations: stations.filter((s) => s.risk === "moderate").length,
          safeStations: stations.filter((s) => s.risk === "safe").length,
          activeAlerts: alerts.filter((a) => a.status !== "Resolved").length,
          criticalAlerts: alerts.filter((a) => a.severity === "critical" && a.status !== "Resolved").length,
          totalInterventions: decisions.length,
          pendingReviewInterventions: decisions.filter((d) => d.status === "Pending Review").length,
          activeInterventions: decisions.filter((d) =>
            ["Approved", "Assigned", "In Execution", "In Progress", "Completion Submitted"].includes(d.status)
          ).length,
          closedInterventions: decisions.filter((d) =>
            ["Verified and Closed", "Completed"].includes(d.status)
          ).length,
        },
        tehsilSummary,
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/policy/retrieve — Grounded retrieval from stored regional policy knowledge base */
router.get(
  "/retrieve",
  requireAuth,
  requirePermission(PERMISSIONS.POLICY_READ),
  async (req, res) => {
    try {
      const { tehsil = "", severity = "", category = "", q = "" } = req.query || {};
      const kb = await retrieveGroundedPolicies({
        tehsil: String(tehsil),
        severity: String(severity),
        category: String(category),
        queryText: String(q),
      });
      return res.json({ success: true, ...kb });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** GET /api/policy/documents — List groundwater policy briefs and directives */
router.get(
  "/documents",
  requireAuth,
  requirePermission(PERMISSIONS.POLICY_READ),
  async (_req, res) => {
    try {
      const { data, error } = await supabase
        .from("policy_documents")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (error) {
        if (isMissingTableError(error)) {
          return res.status(503).json({
            success: false,
            code: "MIGRATION_REQUIRED",
            migrationRequired: true,
            table: "public.policy_documents",
            message:
              "Table 'public.policy_documents' is not created yet. Apply backend/supabase/foundation_migration.sql in Supabase.",
          });
        }
        return res.status(500).json({ success: false, message: error.message });
      }

      return res.json({
        success: true,
        migrationRequired: false,
        count: (data || []).length,
        documents: data || [],
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** POST /api/policy/documents — Create a policy brief or groundwater regulation */
router.post(
  "/documents",
  requireAuth,
  requirePermission(PERMISSIONS.POLICY_MANAGE),
  async (req, res) => {
    try {
      const {
        title,
        category = "Advisory",
        summary,
        content = "",
        targetTehsils = [],
        status = "Active",
        effectiveDate = null,
      } = req.body || {};

      if (!title || !summary) {
        return res.status(400).json({
          success: false,
          message: "title and summary are required.",
        });
      }
      if (!VALID_CATEGORIES.has(category)) {
        return res.status(400).json({ success: false, message: "Invalid policy category." });
      }
      if (!VALID_STATUSES.has(status)) {
        return res.status(400).json({ success: false, message: "Invalid policy status." });
      }

      const docId = `POL-${Date.now().toString().slice(-6)}`;
      const { data, error } = await supabase
        .from("policy_documents")
        .insert({
          id: docId,
          title: String(title).trim(),
          category,
          summary: String(summary).trim(),
          content: String(content || "").trim() || null,
          target_tehsils: Array.isArray(targetTehsils) ? targetTehsils : [],
          status,
          effective_date: effectiveDate || new Date().toISOString().slice(0, 10),
          author_id: req.authUser.id,
          author_name: req.officerProfile?.full_name || req.authUser.email,
        })
        .select()
        .single();

      if (error) {
        if (isMissingTableError(error)) {
          return res.status(503).json({
            success: false,
            code: "MIGRATION_REQUIRED",
            message: "Run backend/supabase/foundation_migration.sql to enable policy_documents.",
          });
        }
        return res.status(500).json({ success: false, message: error.message });
      }

      await recordAuditLog({
        req,
        action: "POLICY_DOCUMENT_CREATED",
        resourceType: "policy_document",
        resourceId: docId,
        statusCode: 201,
        metadata: { category, status },
      });

      return res.status(201).json({ success: true, document: data });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

export default router;

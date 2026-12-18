import { Router } from "express";
import { supabase } from "../config/supabase.js";
import { PERMISSIONS } from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";

const router = Router();

/** GET /api/audit-logs — Paginated system & governance action audit logs */
router.get(
  "/",
  requireAuth,
  requirePermission(PERMISSIONS.AUDIT_LOGS_READ),
  async (req, res) => {
    try {
      const limit = Math.min(200, Math.max(1, Number(req.query?.limit) || 50));

      const [systemLogsRes, actionLogsRes] = await Promise.all([
        supabase
          .from("audit_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(limit),
        supabase
          .from("action_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(limit),
      ]);

      const systemLogsAvailable = !systemLogsRes.error;
      const systemLogs = systemLogsAvailable ? systemLogsRes.data || [] : [];
      const actionLogs = !actionLogsRes.error ? actionLogsRes.data || [] : [];

      return res.json({
        success: true,
        code: systemLogsAvailable ? "OK" : "PARTIAL_MIGRATION_REQUIRED",
        migrationRequired: !systemLogsAvailable,
        systemAuditTableReady: systemLogsAvailable,
        ...(systemLogsAvailable
          ? {}
          : {
              migrationMessage:
                "Table 'public.audit_logs' is not created yet. Apply backend/supabase/foundation_migration.sql in Supabase. Showing existing action_logs.",
            }),
        counts: {
          systemLogs: systemLogs.length,
          actionLogs: actionLogs.length,
        },
        systemLogs,
        actionLogs,
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

export default router;

import { Router } from "express";
import { supabase } from "../config/supabase.js";
import {
  MEASUREMENT_CONVENTIONS,
  PERMISSIONS,
  ROLES,
} from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import { recordAuditLog } from "../services/auditService.js";

const router = Router();
const VALID_REPORT_TYPES = new Set([
  "Inspection",
  "Sensor Maintenance",
  "Extraction Audit",
  "Recharge Verification",
  "Emergency Incident",
]);
const VALID_REVIEW_STATUSES = new Set(["Under Review", "Verified", "Requires Follow-up"]);

function isMissingTableError(error) {
  const msg = String(error?.message || "").toLowerCase();
  return msg.includes("field_reports") && (msg.includes("does not exist") || msg.includes("could not find"));
}

/** GET /api/field-reports — Role-scoped field reports */
router.get(
  "/",
  requireAuth,
  requirePermission(PERMISSIONS.FIELD_REPORTS_READ),
  async (req, res) => {
    try {
      const { status, stationId } = req.query || {};
      let query = supabase
        .from("field_reports")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);

      if (req.authRole === ROLES.FIELD_OFFICER) {
        query = query.eq("officer_id", req.authUser.id);
      }
      if (status && status !== "all") query = query.eq("status", status);
      if (stationId) query = query.eq("station_id", stationId);

      const { data, error } = await query;
      if (error) {
        if (isMissingTableError(error)) {
          return res.status(503).json({
            success: false,
            code: "MIGRATION_REQUIRED",
            migrationRequired: true,
            table: "public.field_reports",
            message:
              "Table 'public.field_reports' is not created yet. Apply backend/supabase/foundation_migration.sql in Supabase.",
          });
        }
        return res.status(500).json({ success: false, message: error.message });
      }

      return res.json({
        success: true,
        migrationRequired: false,
        count: (data || []).length,
        reports: data || [],
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** POST /api/field-reports — Submit a geo-tagged field report */
router.post(
  "/",
  requireAuth,
  requirePermission(PERMISSIONS.FIELD_REPORTS_SUBMIT),
  async (req, res) => {
    try {
      const {
        stationId,
        alertId = null,
        decisionId = null,
        reportType = "Inspection",
        observedCondition,
        observedLevelM = null,
        measurementConvention = MEASUREMENT_CONVENTIONS.UNCONFIRMED,
        latitude = null,
        longitude = null,
        locationSource = "manual",
        photoBase64 = null,
        photoFileName = null,
        photoContentType = null,
        evidenceUrls = [],
      } = req.body || {};

      if (!stationId || !observedCondition || !String(observedCondition).trim()) {
        return res.status(400).json({
          success: false,
          message: "stationId and observedCondition are required.",
        });
      }
      if (!VALID_REPORT_TYPES.has(reportType)) {
        return res.status(400).json({ success: false, message: "Invalid reportType." });
      }

      if (latitude !== null && latitude !== "") {
        const lat = Number(latitude);
        if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
          return res.status(400).json({ success: false, message: "Invalid latitude." });
        }
      }
      if (longitude !== null && longitude !== "") {
        const lng = Number(longitude);
        if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
          return res.status(400).json({ success: false, message: "Invalid longitude." });
        }
      }

      const { data: station } = await supabase
        .from("stations")
        .select("id, name, tehsil, lat, lng")
        .eq("id", String(stationId).trim())
        .maybeSingle();

      if (!station) {
        return res.status(404).json({
          success: false,
          message: `Station '${stationId}' not found.`,
        });
      }

      const reportId = `FR-${Date.now().toString().slice(-6)}`;
      const parsedLevel =
        observedLevelM !== null && observedLevelM !== "" && Number.isFinite(Number(observedLevelM))
          ? Number(Number(observedLevelM).toFixed(2))
          : null;

      // Optional photo upload to Supabase Storage (`action-evidence` bucket)
      const finalEvidenceUrls = Array.isArray(evidenceUrls) ? [...evidenceUrls] : [];
      if (photoBase64 && photoFileName) {
        try {
          const safeName = String(photoFileName).replace(/[^a-zA-Z0-9._-]/g, "_");
          const storagePath = `field-reports/${reportId}/${Date.now()}_${safeName}`;
          const cleanB64 = String(photoBase64).replace(/^data:[^;]+;base64,/, "");
          const buf = Buffer.from(cleanB64, "base64");
          if (buf.length <= 8 * 1024 * 1024) {
            const { error: upErr } = await supabase.storage
              .from("action-evidence")
              .upload(storagePath, buf, {
                contentType: photoContentType || "image/jpeg",
                upsert: false,
              });
            if (!upErr) {
              const { data: signed } = await supabase.storage
                .from("action-evidence")
                .createSignedUrl(storagePath, 60 * 60 * 24 * 7);
              finalEvidenceUrls.push({
                name: safeName,
                path: storagePath,
                contentType: photoContentType || "image/jpeg",
                uploadedAt: new Date().toISOString(),
                signedUrl: signed?.signedUrl || null,
              });
            }
          }
        } catch {
          // Non-blocking storage fallback
        }
      }

      const linkagePrefix = [
        alertId ? `Alert:${alertId}` : null,
        decisionId ? `Decision:${decisionId}` : null,
        `Loc:${locationSource === "gps" ? "GPS" : "Manual"}`,
      ]
        .filter(Boolean)
        .join(" | ");

      const enrichedCondition = `[${linkagePrefix}] ${String(observedCondition).trim()}`;

      const { data: created, error } = await supabase
        .from("field_reports")
        .insert({
          id: reportId,
          station_id: station.id,
          station_name: station.name,
          tehsil: station.tehsil,
          officer_id: req.authUser.id,
          officer_name: req.officerProfile?.full_name || req.authUser.email,
          report_type: reportType,
          observed_condition: enrichedCondition,
          observed_level_m: parsedLevel,
          measurement_convention: Object.values(MEASUREMENT_CONVENTIONS).includes(measurementConvention)
            ? measurementConvention
            : MEASUREMENT_CONVENTIONS.UNCONFIRMED,
          latitude: latitude !== null && latitude !== "" ? Number(latitude) : Number(station.lat),
          longitude: longitude !== null && longitude !== "" ? Number(longitude) : Number(station.lng),
          evidence_urls: finalEvidenceUrls,
          status: "Submitted",
        })
        .select()
        .single();

      if (error) {
        if (isMissingTableError(error)) {
          return res.status(503).json({
            success: false,
            code: "MIGRATION_REQUIRED",
            message:
              "Table 'public.field_reports' does not exist yet. Run backend/supabase/foundation_migration.sql first.",
          });
        }
        return res.status(500).json({ success: false, message: error.message });
      }

      await recordAuditLog({
        req,
        action: "FIELD_REPORT_SUBMITTED",
        resourceType: "field_report",
        resourceId: reportId,
        statusCode: 201,
        metadata: { stationId: station.id, reportType },
      });

      return res.status(201).json({ success: true, report: created });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

/** PATCH /api/field-reports/:id/review — Supervisor reviews a field report */
router.patch(
  "/:id/review",
  requireAuth,
  requirePermission(PERMISSIONS.FIELD_REPORTS_REVIEW),
  async (req, res) => {
    try {
      const reportId = req.params.id;
      const { status, reviewRemarks = "" } = req.body || {};

      if (!status || !VALID_REVIEW_STATUSES.has(status)) {
        return res.status(400).json({
          success: false,
          message: "status must be one of: Under Review, Verified, Requires Follow-up.",
        });
      }

      const now = new Date().toISOString();
      const { data: updated, error } = await supabase
        .from("field_reports")
        .update({
          status,
          reviewer_id: req.authUser.id,
          review_remarks: String(reviewRemarks || "").trim() || null,
          reviewed_at: now,
          updated_at: now,
        })
        .eq("id", reportId)
        .select()
        .maybeSingle();

      if (error) {
        if (isMissingTableError(error)) {
          return res.status(503).json({
            success: false,
            code: "MIGRATION_REQUIRED",
            message: "Run backend/supabase/foundation_migration.sql to enable field_reports.",
          });
        }
        return res.status(500).json({ success: false, message: error.message });
      }
      if (!updated) {
        return res.status(404).json({ success: false, message: `Field report '${reportId}' not found.` });
      }

      await recordAuditLog({
        req,
        action: "FIELD_REPORT_REVIEWED",
        resourceType: "field_report",
        resourceId: reportId,
        metadata: { status },
      });

      return res.json({ success: true, report: updated });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

export default router;

import { Router } from "express";
import { supabase } from "../config/supabase.js";
import {
  PERMISSIONS,
  ROLES,
  hasPermission,
  isJurisdictionScopedRole,
} from "../config/rbac.js";
import { requireAuth, requirePermission } from "../middleware/authMiddleware.js";
import { recordAuditLog } from "../services/auditService.js";
import { evaluateStationRiskProfile } from "../services/crisisDecisionDatabaseService.js";

const router = Router();

/** GET /api/actions/risk-assessment/:stationId?horizon=30 — Explainable Crisis Decision & Intervention Recommendation */
router.get(
  "/risk-assessment/:stationId",
  requireAuth,
  requirePermission(PERMISSIONS.INTERVENTIONS_READ),
  async (req, res) => {
    try {
      const horizonDays = Number(req.query?.horizon) || 30;
      const result = await evaluateStationRiskProfile(req.params.stationId, { horizonDays });
      if (!result) {
        return res.status(404).json({ success: false, message: "Station not found." });
      }
      return res.json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  }
);

const EVIDENCE_BUCKET = "action-evidence";
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "text/plain",
]);

async function ensureEvidenceBucket() {
  const { data: buckets } = await supabase.storage.listBuckets();
  const exists = (buckets || []).some((b) => b.name === EVIDENCE_BUCKET);
  if (!exists) {
    await supabase.storage.createBucket(EVIDENCE_BUCKET, {
      public: false,
      fileSizeLimit: 8 * 1024 * 1024,
    });
  }
}

async function logActionEvent({
  decisionId,
  actorUser,
  actorProfile,
  actorRole,
  actionType,
  fromStatus,
  toStatus,
  remarks,
  evidenceUrls = [],
}) {
  await supabase.from("action_logs").insert({
    decision_id: decisionId,
    actor_id: actorUser.id,
    actor_name: actorProfile?.full_name || actorUser.email,
    actor_role: actorRole,
    action_type: actionType,
    from_status: fromStatus,
    to_status: toStatus,
    remarks: remarks || null,
    evidence_urls: evidenceUrls,
  });
}

function isActionOverdue(action) {
  if (!action.due_at) return false;
  if (action.status === "Verified and Closed" || action.status === "Dismissed") return false;
  return new Date(action.due_at).getTime() < Date.now();
}

/** GET /api/actions — Role-scoped list of actions + audit logs */
router.get("/", requireAuth, requirePermission(PERMISSIONS.INTERVENTIONS_READ), async (req, res) => {
  try {
    let query = supabase
      .from("decisions")
      .select("*")
      .order("urgency_score", { ascending: false });

    if (isJurisdictionScopedRole(req.authRole)) {
      query = query.eq("assigned_officer_id", req.authUser.id);
    }

    const { data: actions, error } = await query;
    if (error) {
      return res.status(500).json({ success: false, message: error.message });
    }

    const ids = (actions || []).map((a) => a.id);
    let logsByDecision = {};
    if (ids.length > 0) {
      const { data: logs } = await supabase
        .from("action_logs")
        .select("*")
        .in("decision_id", ids)
        .order("created_at", { ascending: false });

      logsByDecision = (logs || []).reduce((acc, log) => {
        if (!acc[log.decision_id]) acc[log.decision_id] = [];
        acc[log.decision_id].push(log);
        return acc;
      }, {});
    }

    return res.json({
      success: true,
      role: req.authRole,
      actions: (actions || []).map((a) => ({
        ...a,
        overdue: isActionOverdue(a),
        logs: logsByDecision[a.id] || [],
      })),
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** GET /api/actions/summary — District leadership or Field Officer dashboard summary metrics */
router.get("/summary", requireAuth, requirePermission(PERMISSIONS.INTERVENTIONS_READ), async (req, res) => {
  try {
    if (!isJurisdictionScopedRole(req.authRole)) {
      const [officersRes, decisionsRes] = await Promise.all([
        supabase.from("officer_profiles").select("id, role, status"),
        supabase.from("decisions").select("*"),
      ]);

      const officers = (officersRes.data || []).filter((o) =>
        [ROLES.ADMIN, ROLES.FIELD_OFFICER].includes(o.role)
      );
      const decisions = decisionsRes.data || [];

      return res.json({
        success: true,
        role: req.authRole,
        summary: {
          totalOfficers: officers.length,
          activeOfficers: officers.filter((o) => o.status === "Active").length,
          totalActions: decisions.length,
          totalAssigned: decisions.filter((d) => Boolean(d.assigned_officer_id)).length,
          pendingApprovals: decisions.filter((d) => d.status === "Pending Review").length,
          inExecution: decisions.filter(
            (d) => d.status === "In Execution" || d.status === "In Progress"
          ).length,
          awaitingVerification: decisions.filter(
            (d) => d.status === "Completion Submitted"
          ).length,
          overdueActions: decisions.filter(isActionOverdue).length,
          completedVerified: decisions.filter(
            (d) => d.status === "Verified and Closed" || d.status === "Completed"
          ).length,
        },
      });
    }

    const { data: myActions, error } = await supabase
      .from("decisions")
      .select("*")
      .eq("assigned_officer_id", req.authUser.id);

    if (error) {
      return res.status(500).json({ success: false, message: error.message });
    }

    const list = myActions || [];
    return res.json({
      success: true,
      role: req.authRole,
      summary: {
        assignedAreasCount: req.officerJurisdictions.length,
        totalAssigned: list.length,
        pendingTasks: list.filter(
          (d) => d.status === "Assigned" || d.status === "Returned for Revision"
        ).length,
        newAssignments: list.filter(
          (d) => d.status === "Assigned" && !d.acknowledged_at
        ).length,
        inExecution: list.filter(
          (d) => d.status === "In Execution" || d.status === "In Progress"
        ).length,
        awaitingVerification: list.filter((d) => d.status === "Completion Submitted").length,
        verifiedCompleted: list.filter(
          (d) => d.status === "Verified and Closed" || d.status === "Completed"
        ).length,
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** POST /api/actions — Issue a new official directive (Super Admin, Water Manager, Policymaker) */
router.post("/", requireAuth, requirePermission(PERMISSIONS.INTERVENTIONS_CREATE), async (req, res) => {
  try {
    const {
      stationId,
      affectedLocation,
      priority = "P2 — High",
      urgency = "Within 72 Hours",
      detectedCondition,
      recommendedAction,
      assignedOfficerId = null,
      dueAt = null,
    } = req.body || {};

    if (!stationId || !affectedLocation || !detectedCondition || !recommendedAction) {
      return res.status(400).json({
        success: false,
        message: "stationId, affectedLocation, detectedCondition, and recommendedAction are required.",
      });
    }

    let officerName = null;
    if (assignedOfficerId) {
      const { data: off } = await supabase
        .from("officer_profiles")
        .select("id, full_name, status")
        .eq("id", assignedOfficerId)
        .maybeSingle();
      if (!off) {
        return res.status(404).json({ success: false, message: "Selected officer not found." });
      }
      if (off.status !== "Active") {
        return res.status(400).json({ success: false, message: "Cannot assign to an Inactive officer." });
      }
      officerName = off.full_name;
    }

    const now = new Date().toISOString();
    const newId = `DEC-${Date.now().toString().slice(-4)}`;
    const initialStatus = assignedOfficerId ? "Assigned" : "Approved";

    const { data: created, error } = await supabase
      .from("decisions")
      .insert({
        id: newId,
        priority,
        urgency_score: priority.startsWith("P1") ? 92 : 78,
        station_id: stationId,
        affected_location: affectedLocation,
        detected_condition: detectedCondition,
        evidence: `Issued by Super Admin (${req.officerProfile.full_name})`,
        recommended_action: recommendedAction,
        urgency,
        expected_outcome: "Mitigate groundwater stress and enforce district directive.",
        data_reliability_pct: 95,
        status: initialStatus,
        rule_basis: "Super Admin Directive",
        assigned_officer: officerName,
        assigned_officer_id: assignedOfficerId || null,
        assigned_by: assignedOfficerId ? req.authUser.id : null,
        assigned_at: assignedOfficerId ? now : null,
        due_at: dueAt || new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
        updated_at: now,
      })
      .select()
      .single();

    if (error) {
      return res.status(500).json({ success: false, message: error.message });
    }

    await logActionEvent({
      decisionId: newId,
      actorUser: req.authUser,
      actorProfile: req.officerProfile,
      actorRole: req.authRole,
      actionType: assignedOfficerId ? "DIRECTIVE_ISSUED_AND_ASSIGNED" : "DIRECTIVE_ISSUED",
      fromStatus: null,
      toStatus: initialStatus,
      remarks: assignedOfficerId ? `Assigned to ${officerName}` : "Approved directive issued",
    });

    return res.status(201).json({ success: true, action: created });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** PATCH /api/actions/:id — Workflow state transitions for Super Admin & Assigned Officer */
router.patch("/:id", requireAuth, async (req, res) => {
  try {
    const actionId = req.params.id;
    const {
      operation,
      assignedOfficerId,
      dueAt,
      progressPct,
      remarks,
      completionReport,
      verificationRemarks,
    } = req.body || {};

    const { data: existing, error: fetchError } = await supabase
      .from("decisions")
      .select("*")
      .eq("id", actionId)
      .maybeSingle();

    if (fetchError) {
      return res.status(500).json({ success: false, message: fetchError.message });
    }
    if (!existing) {
      return res.status(404).json({ success: false, message: `Action '${actionId}' not found.` });
    }

    const now = new Date().toISOString();
    const role = req.authRole;
    const updatePayload = { updated_at: now };
    let nextStatus = existing.status;
    let actionType = String(operation || "").toUpperCase();
    let logRemarks = remarks || verificationRemarks || completionReport || "";

    const canApprove = hasPermission(role, PERMISSIONS.INTERVENTIONS_APPROVE);
    const canAssign = hasPermission(role, PERMISSIONS.INTERVENTIONS_ASSIGN);
    const canExecute = hasPermission(role, PERMISSIONS.INTERVENTIONS_EXECUTE);

    if (["approve", "dismiss", "verify_close", "return_revision"].includes(operation)) {
      if (!canApprove) {
        return res.status(403).json({
          success: false,
          message: "Your role does not have permission to approve, dismiss, verify, or return actions.",
        });
      }
      if (operation === "approve") {
        nextStatus = "Approved";
      } else if (operation === "dismiss") {
        nextStatus = "Dismissed";
      } else if (operation === "verify_close") {
        if (existing.status !== "Completion Submitted") {
          return res.status(400).json({
            success: false,
            message: "Only actions in 'Completion Submitted' status can be verified and closed.",
          });
        }
        nextStatus = "Verified and Closed";
        updatePayload.verified_by = req.authUser.id;
        updatePayload.verified_at = now;
        updatePayload.verification_remarks = verificationRemarks || "Verified and closed by authority.";
        logRemarks = updatePayload.verification_remarks;
      } else if (operation === "return_revision") {
        if (!verificationRemarks || !String(verificationRemarks).trim()) {
          return res.status(400).json({
            success: false,
            message: "Remarks are required when returning an action to an officer for revision.",
          });
        }
        nextStatus = "Returned for Revision";
        updatePayload.verification_remarks = String(verificationRemarks).trim();
        logRemarks = updatePayload.verification_remarks;
      }
    } else if (operation === "assign") {
      if (!canAssign) {
        return res.status(403).json({
          success: false,
          message: "Your role does not have permission to assign actions.",
        });
      }
      if (!assignedOfficerId) {
        return res.status(400).json({ success: false, message: "assignedOfficerId is required." });
      }
      const { data: officer } = await supabase
        .from("officer_profiles")
        .select("id, full_name, status, role")
        .eq("id", assignedOfficerId)
        .maybeSingle();

      if (!officer || ![ROLES.ADMIN, ROLES.FIELD_OFFICER].includes(officer.role)) {
        return res.status(404).json({ success: false, message: "Target Admin/Field Officer not found." });
      }
      if (officer.status !== "Active") {
        return res.status(400).json({ success: false, message: "Cannot assign action to an Inactive officer." });
      }

      if (
        existing.assigned_officer_id === officer.id &&
        existing.status === "Assigned"
      ) {
        return res.json({
          success: true,
          action: existing,
          message: `Action '${actionId}' is already assigned to ${officer.full_name}.`,
        });
      }

      nextStatus = "Assigned";
      updatePayload.assigned_officer_id = officer.id;
      updatePayload.assigned_officer = officer.full_name;
      updatePayload.assigned_by = req.authUser.id;
      updatePayload.assigned_at = now;
      updatePayload.acknowledged_at = null;
      if (dueAt) updatePayload.due_at = dueAt;
      else if (!existing.due_at) {
        updatePayload.due_at = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
      }
      logRemarks = remarks || `Assigned to ${officer.full_name}`;
    } else if (["acknowledge", "start_execution", "update_progress", "submit_completion"].includes(operation)) {
      if (!canExecute) {
        return res.status(403).json({
          success: false,
          message: "Your role does not have permission to execute field actions.",
        });
      }
      if (isJurisdictionScopedRole(role) && existing.assigned_officer_id !== req.authUser.id) {
        return res.status(403).json({
          success: false,
          message: "Access denied: This action is not assigned to your officer account.",
        });
      }

      if (operation === "acknowledge") {
        updatePayload.acknowledged_at = now;
        logRemarks = remarks || "Assignment acknowledged by officer.";
      } else if (operation === "start_execution") {
        if (!["Assigned", "Returned for Revision", "Approved"].includes(existing.status)) {
          return res.status(400).json({
            success: false,
            message: `Cannot start execution from '${existing.status}'.`,
          });
        }
        nextStatus = "In Execution";
        updatePayload.acknowledged_at = existing.acknowledged_at || now;
        updatePayload.started_at = existing.started_at || now;
        if (remarks) updatePayload.officer_remarks = remarks;
      } else if (operation === "update_progress") {
        if (existing.status !== "In Execution" && existing.status !== "Returned for Revision") {
          return res.status(400).json({
            success: false,
            message: "Start execution before updating progress.",
          });
        }
        nextStatus = "In Execution";
        if (progressPct !== undefined) {
          const pct = Math.max(0, Math.min(100, Number(progressPct)));
          updatePayload.progress_pct = Number.isFinite(pct) ? pct : existing.progress_pct;
        }
        if (remarks !== undefined) updatePayload.officer_remarks = remarks;
      } else if (operation === "submit_completion") {
        if (!["In Execution", "Returned for Revision"].includes(existing.status)) {
          return res.status(400).json({
            success: false,
            message: "Action must be In Execution before submitting a completion report.",
          });
        }
        if (!completionReport || !String(completionReport).trim()) {
          return res.status(400).json({
            success: false,
            message: "A completion report summary is required.",
          });
        }
        nextStatus = "Completion Submitted";
        updatePayload.progress_pct = 100;
        updatePayload.completion_report = String(completionReport).trim();
        updatePayload.completion_submitted_at = now;
        if (remarks) updatePayload.officer_remarks = remarks;
        logRemarks = updatePayload.completion_report;
      }
    } else {
      return res.status(400).json({
        success: false,
        message: `Unsupported operation '${operation}'.`,
      });
    }

    updatePayload.status = nextStatus;

    const { data: updated, error: updateError } = await supabase
      .from("decisions")
      .update(updatePayload)
      .eq("id", actionId)
      .select()
      .single();

    if (updateError) {
      return res.status(500).json({ success: false, message: updateError.message });
    }

    await logActionEvent({
      decisionId: actionId,
      actorUser: req.authUser,
      actorProfile: req.officerProfile,
      actorRole: req.authRole,
      actionType,
      fromStatus: existing.status,
      toStatus: nextStatus,
      remarks: logRemarks,
    });

    await recordAuditLog({
      req,
      action: `ACTION_${actionType}`,
      resourceType: "decision",
      resourceId: actionId,
      metadata: { fromStatus: existing.status, toStatus: nextStatus },
    });

    return res.json({ success: true, action: updated });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** POST /api/actions/:id/evidence — Upload completion evidence to Supabase Storage */
router.post("/:id/evidence", requireAuth, async (req, res) => {
  try {
    const actionId = req.params.id;
    const { fileName, contentType, base64Data } = req.body || {};

    if (!fileName || !contentType || !base64Data) {
      return res.status(400).json({
        success: false,
        message: "fileName, contentType, and base64Data are required.",
      });
    }
    if (!ALLOWED_MIME_TYPES.has(contentType)) {
      return res.status(400).json({
        success: false,
        message: "Only JPEG, PNG, WebP, PDF, or TXT files are allowed.",
      });
    }

    const { data: existing, error: fetchError } = await supabase
      .from("decisions")
      .select("*")
      .eq("id", actionId)
      .maybeSingle();

    if (fetchError) return res.status(500).json({ success: false, message: fetchError.message });
    if (!existing) return res.status(404).json({ success: false, message: "Action not found." });

    if (isJurisdictionScopedRole(req.authRole) && existing.assigned_officer_id !== req.authUser.id) {
      return res.status(403).json({
        success: false,
        message: "Access denied: Only the assigned officer or supervising authority can upload evidence.",
      });
    }

    await ensureEvidenceBucket();

    const safeName = String(fileName).replace(/[^a-zA-Z0-9._-]/g, "_");
    const storagePath = `${actionId}/${Date.now()}_${safeName}`;
    const cleanBase64 = String(base64Data).replace(/^data:[^;]+;base64,/, "");
    const buffer = Buffer.from(cleanBase64, "base64");

    if (buffer.length > 8 * 1024 * 1024) {
      return res.status(400).json({ success: false, message: "File exceeds 8 MB limit." });
    }

    const { error: uploadError } = await supabase.storage
      .from(EVIDENCE_BUCKET)
      .upload(storagePath, buffer, { contentType, upsert: false });

    if (uploadError) {
      return res.status(500).json({ success: false, message: uploadError.message });
    }

    const { data: signedData } = await supabase.storage
      .from(EVIDENCE_BUCKET)
      .createSignedUrl(storagePath, 60 * 60 * 24 * 7);

    const existingList = Array.isArray(existing.evidence_urls) ? existing.evidence_urls : [];
    const newEntry = {
      name: safeName,
      path: storagePath,
      contentType,
      uploadedBy: req.officerProfile.full_name,
      uploadedAt: new Date().toISOString(),
      signedUrl: signedData?.signedUrl || null,
    };
    const updatedList = [...existingList, newEntry];

    const { data: updated, error: dbErr } = await supabase
      .from("decisions")
      .update({ evidence_urls: updatedList, updated_at: new Date().toISOString() })
      .eq("id", actionId)
      .select()
      .single();

    if (dbErr) {
      return res.status(500).json({ success: false, message: dbErr.message });
    }

    await logActionEvent({
      decisionId: actionId,
      actorUser: req.authUser,
      actorProfile: req.officerProfile,
      actorRole: req.authRole,
      actionType: "EVIDENCE_UPLOADED",
      fromStatus: existing.status,
      toStatus: existing.status,
      remarks: `Uploaded ${safeName}`,
      evidenceUrls: [newEntry],
    });

    return res.status(201).json({ success: true, evidence: newEntry, action: updated });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** GET /api/actions/:id/evidence-url?path=... — Refresh signed download link */
router.get("/:id/evidence-url", requireAuth, async (req, res) => {
  try {
    const actionId = req.params.id;
    const path = String(req.query?.path || "");
    if (!path.startsWith(`${actionId}/`)) {
      return res.status(400).json({ success: false, message: "Invalid evidence path." });
    }

    const { data: existing } = await supabase
      .from("decisions")
      .select("assigned_officer_id")
      .eq("id", actionId)
      .maybeSingle();

    if (!existing) return res.status(404).json({ success: false, message: "Action not found." });
    if (isJurisdictionScopedRole(req.authRole) && existing.assigned_officer_id !== req.authUser.id) {
      return res.status(403).json({ success: false, message: "Access denied." });
    }

    const { data, error } = await supabase.storage
      .from(EVIDENCE_BUCKET)
      .createSignedUrl(path, 3600);

    if (error) return res.status(500).json({ success: false, message: error.message });
    return res.json({ success: true, signedUrl: data.signedUrl });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;

import { Router } from "express";
import { supabase } from "../config/supabase.js";
import {
  PERMISSIONS,
  ROLES,
  ROLE_METADATA,
} from "../config/rbac.js";
import {
  requireAuth,
  requirePermission,
  requireSuperAdmin,
} from "../middleware/authMiddleware.js";
import { recordAuditLog } from "../services/auditService.js";

const router = Router();

const ASSIGNABLE_ROLES = new Set([
  ROLES.ADMIN,
  ROLES.POLICYMAKER,
  ROLES.RESEARCHER,
  ROLES.WATER_MANAGER,
  ROLES.FIELD_OFFICER,
]);

/** GET /api/officers/me — Current authenticated user's role, permissions, profile, and jurisdictions */
router.get("/me", requireAuth, (req, res) => {
  res.json({
    success: true,
    user: {
      id: req.authUser.id,
      email: req.authUser.email,
      role: req.authRole,
    },
    roleMeta: req.roleMeta,
    permissions: req.authPermissions,
    profile: req.officerProfile,
    jurisdictions: req.officerJurisdictions,
  });
});

/** POST /api/officers/change-password — Authenticated user updates own password */
router.post("/change-password", requireAuth, async (req, res) => {
  try {
    const { newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 8) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 8 characters long.",
      });
    }

    const { error } = await supabase.auth.admin.updateUserById(req.authUser.id, {
      password: String(newPassword),
    });

    if (error) {
      return res.status(400).json({ success: false, message: error.message });
    }

    await recordAuditLog({
      req,
      action: "PASSWORD_CHANGED",
      resourceType: "officer",
      resourceId: req.authUser.id,
    });

    return res.json({ success: true, message: "Password updated successfully." });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** GET /api/officers/jurisdiction-options — Actual tehsils & stations from Supabase */
router.get("/jurisdiction-options", requireAuth, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("stations")
      .select("id, name, tehsil, location")
      .order("tehsil", { ascending: true });

    if (error) {
      return res.status(500).json({ success: false, message: error.message });
    }

    const tehsils = [
      ...new Set(
        (data || [])
          .map((s) => s.tehsil)
          .filter((t) => t && t !== "Unspecified" && t !== "-")
      ),
    ].sort();

    return res.json({
      success: true,
      tehsils,
      stations: data || [],
      roles: Object.entries(ROLE_METADATA)
        .filter(([key]) => key !== ROLES.SUPER_ADMIN)
        .map(([value, meta]) => ({ value, label: meta.label, description: meta.description })),
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** GET /api/officers — Super Admin or Water Manager lists registered governance accounts */
router.get("/", requireAuth, requirePermission(PERMISSIONS.USERS_READ), async (_req, res) => {
  try {
    const [profilesRes, jurisdictionsRes, decisionsRes] = await Promise.all([
      supabase.from("officer_profiles").select("*").order("created_at", { ascending: false }),
      supabase.from("officer_jurisdictions").select("*"),
      supabase.from("decisions").select("id, assigned_officer_id, status"),
    ]);

    if (profilesRes.error) {
      return res.status(500).json({ success: false, message: profilesRes.error.message });
    }

    const jurByOfficer = new Map();
    for (const j of jurisdictionsRes.data || []) {
      if (!jurByOfficer.has(j.officer_id)) jurByOfficer.set(j.officer_id, []);
      jurByOfficer.get(j.officer_id).push(j);
    }

    const countsByOfficer = new Map();
    for (const d of decisionsRes.data || []) {
      if (!d.assigned_officer_id) continue;
      if (!countsByOfficer.has(d.assigned_officer_id)) {
        countsByOfficer.set(d.assigned_officer_id, { total: 0, active: 0, closed: 0 });
      }
      const c = countsByOfficer.get(d.assigned_officer_id);
      c.total += 1;
      if (d.status === "Verified and Closed" || d.status === "Completed") {
        c.closed += 1;
      } else {
        c.active += 1;
      }
    }

    const officers = (profilesRes.data || []).map((p) => ({
      ...p,
      roleLabel: ROLE_METADATA[p.role]?.label || p.role,
      jurisdictions: jurByOfficer.get(p.id) || [],
      actionStats: countsByOfficer.get(p.id) || { total: 0, active: 0, closed: 0 },
    }));

    return res.json({ success: true, officers });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** POST /api/officers — Super Admin creates a new governance/officer account */
router.post("/", requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    const {
      fullName,
      email,
      password,
      designation,
      department,
      role = ROLES.ADMIN,
      status = "Active",
      jurisdictions = [],
    } = req.body || {};

    if (!fullName || !email || !password || !designation || !department) {
      return res.status(400).json({
        success: false,
        message: "fullName, email, password, designation, and department are required.",
      });
    }
    if (String(password).length < 8) {
      return res.status(400).json({
        success: false,
        message: "Initial password must be at least 8 characters.",
      });
    }

    const normalizedRole = ASSIGNABLE_ROLES.has(role) ? role : null;
    if (!normalizedRole) {
      return res.status(400).json({
        success: false,
        message: `Invalid role '${role}'. Allowed: ${[...ASSIGNABLE_ROLES].join(", ")}.`,
      });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const { data: createdAuth, error: authError } = await supabase.auth.admin.createUser({
      email: normalizedEmail,
      password: String(password),
      email_confirm: true,
      app_metadata: { role: normalizedRole },
      user_metadata: { full_name: String(fullName).trim() },
    });

    if (authError || !createdAuth?.user) {
      return res.status(400).json({
        success: false,
        message: authError?.message || "Failed to provision user auth account.",
      });
    }

    const officerId = createdAuth.user.id;
    const { error: profileError } = await supabase.from("officer_profiles").insert({
      id: officerId,
      full_name: String(fullName).trim(),
      email: normalizedEmail,
      designation: String(designation).trim(),
      department: String(department).trim(),
      role: normalizedRole,
      status: status === "Inactive" ? "Inactive" : "Active",
      created_by: req.authUser.id,
    });

    if (profileError) {
      await supabase.auth.admin.deleteUser(officerId);
      return res.status(500).json({ success: false, message: profileError.message });
    }

    const cleanJurisdictions = (Array.isArray(jurisdictions) ? jurisdictions : [])
      .filter((j) => j && j.areaName)
      .map((j) => ({
        officer_id: officerId,
        area_type: ["tehsil", "station", "village"].includes(j.areaType) ? j.areaType : "tehsil",
        area_name: String(j.areaName).trim(),
        station_id: j.stationId || null,
      }));

    if (cleanJurisdictions.length > 0) {
      const { error: jurError } = await supabase
        .from("officer_jurisdictions")
        .insert(cleanJurisdictions);
      if (jurError) {
        return res.status(500).json({ success: false, message: jurError.message });
      }
    }

    await recordAuditLog({
      req,
      action: "USER_ACCOUNT_CREATED",
      resourceType: "officer_profile",
      resourceId: officerId,
      statusCode: 201,
      metadata: { email: normalizedEmail, role: normalizedRole },
    });

    return res.status(201).json({
      success: true,
      message: `${ROLE_METADATA[normalizedRole]?.label || normalizedRole} account created for ${fullName}.`,
      officerId,
      role: normalizedRole,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** PATCH /api/officers/:id — Super Admin updates user status, role, details, or jurisdictions */
router.patch("/:id", requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    const officerId = req.params.id;
    const { fullName, designation, department, role, status, jurisdictions } = req.body || {};

    const { data: existing, error: fetchErr } = await supabase
      .from("officer_profiles")
      .select("*")
      .eq("id", officerId)
      .maybeSingle();

    if (fetchErr) return res.status(500).json({ success: false, message: fetchErr.message });
    if (!existing) return res.status(404).json({ success: false, message: "Officer not found." });

    const updates = { updated_at: new Date().toISOString() };
    if (fullName) updates.full_name = String(fullName).trim();
    if (designation) updates.designation = String(designation).trim();
    if (department) updates.department = String(department).trim();

    if (role && existing.role !== ROLES.SUPER_ADMIN) {
      if (!ASSIGNABLE_ROLES.has(role)) {
        return res.status(400).json({ success: false, message: `Invalid role '${role}'.` });
      }
      updates.role = role;
      await supabase.auth.admin.updateUserById(officerId, {
        app_metadata: { role },
      });
    }

    if (status === "Active" || status === "Inactive") {
      updates.status = status;
      await supabase.auth.admin.updateUserById(officerId, {
        ban_duration: status === "Inactive" ? "876000h" : "none",
      });
    }

    const { error: updateErr } = await supabase
      .from("officer_profiles")
      .update(updates)
      .eq("id", officerId);

    if (updateErr) return res.status(500).json({ success: false, message: updateErr.message });

    if (Array.isArray(jurisdictions)) {
      await supabase.from("officer_jurisdictions").delete().eq("officer_id", officerId);
      const rows = jurisdictions
        .filter((j) => j && j.areaName)
        .map((j) => ({
          officer_id: officerId,
          area_type: ["tehsil", "station", "village"].includes(j.areaType) ? j.areaType : "tehsil",
          area_name: String(j.areaName).trim(),
          station_id: j.stationId || null,
        }));
      if (rows.length > 0) {
        const { error: jurErr } = await supabase.from("officer_jurisdictions").insert(rows);
        if (jurErr) return res.status(500).json({ success: false, message: jurErr.message });
      }
    }

    await recordAuditLog({
      req,
      action: "USER_ACCOUNT_UPDATED",
      resourceType: "officer_profile",
      resourceId: officerId,
      metadata: { updatedFields: Object.keys(updates) },
    });

    return res.json({ success: true, message: "Officer updated successfully." });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;

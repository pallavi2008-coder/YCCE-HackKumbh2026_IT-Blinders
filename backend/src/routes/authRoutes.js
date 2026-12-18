import { Router } from "express";
import { supabase } from "../config/supabase.js";
import { ROLE_METADATA, ROLE_PERMISSIONS } from "../config/rbac.js";
import { invalidateAuthCache, requireAuth } from "../middleware/authMiddleware.js";
import { recordAuditLog } from "../services/auditService.js";

const router = Router();

/** GET /api/auth/me — Current authenticated user, role, permissions, profile & jurisdictions */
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

/** GET /api/auth/permissions — Current role permissions & governance catalog */
router.get("/permissions", requireAuth, (req, res) => {
  res.json({
    success: true,
    role: req.authRole,
    roleMeta: req.roleMeta,
    permissions: req.authPermissions,
    ...(req.authRole === "super_admin"
      ? { roleCatalog: ROLE_METADATA, rolePermissionMatrix: ROLE_PERMISSIONS }
      : {}),
  });
});

/** POST /api/auth/change-password — Authenticated user updates own password */
router.post("/change-password", requireAuth, async (req, res) => {
  try {
    const { newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 8) {
      return res.status(400).json({
        success: false,
        code: "WEAK_PASSWORD",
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
      resourceType: "auth",
      resourceId: req.authUser.id,
      statusCode: 200,
    });

    return res.json({ success: true, message: "Password updated successfully." });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

/** POST /api/auth/logout — Records session termination and evicts verified-session cache */
router.post("/logout", requireAuth, async (req, res) => {
  try {
    invalidateAuthCache(req.authToken);
    await recordAuditLog({
      req,
      action: "USER_LOGOUT",
      resourceType: "auth",
      resourceId: req.authUser.id,
      statusCode: 200,
    });

    return res.json({
      success: true,
      message: "Session logged out successfully.",
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;

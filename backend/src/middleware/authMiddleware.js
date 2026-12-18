import crypto from "node:crypto";
import { hasServiceRoleKey, supabase } from "../config/supabase.js";
import {
  ROLES,
  ROLE_METADATA,
  VALID_ROLES,
  getPermissionsForRole,
  hasPermission,
} from "../config/rbac.js";
import { recordAuditLog } from "../services/auditService.js";

// Short-lived (60s) verified-session cache keyed by SHA-256 of Bearer token.
// Eliminates redundant remote Supabase Auth round-trips and transient 25s timeouts
// while respecting JWT expiry and immediate eviction on logout/password change.
const VERIFIED_SESSION_CACHE = new Map();
const SESSION_CACHE_TTL_MS = 60_000;

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function getJwtExpMs(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function invalidateAuthCache(token) {
  if (!token) return;
  VERIFIED_SESSION_CACHE.delete(hashToken(token));
}

export async function requireAuth(req, res, next) {
  try {
    if (!supabase || !hasServiceRoleKey) {
      return res.status(503).json({
        success: false,
        code: "AUTH_BACKEND_UNCONFIGURED",
        message: "Backend Supabase service role is not configured.",
      });
    }

    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      return res.status(401).json({
        success: false,
        code: "AUTH_REQUIRED",
        message: "Authentication required. Please sign in.",
      });
    }

    const tokenKey = hashToken(token);
    const cached = VERIFIED_SESSION_CACHE.get(tokenKey);
    const nowMs = Date.now();
    if (cached && nowMs < cached.expiresAtMs) {
      req.authUser = cached.authUser;
      req.authRole = cached.authRole;
      req.authPermissions = cached.authPermissions;
      req.roleMeta = cached.roleMeta;
      req.officerProfile = cached.officerProfile;
      req.officerJurisdictions = cached.officerJurisdictions;
      req.authToken = token;
      return next();
    }
    if (cached) VERIFIED_SESSION_CACHE.delete(tokenKey);

    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) {
      return res.status(401).json({
        success: false,
        code: "INVALID_SESSION",
        message: "Invalid or expired session token. Please sign in again.",
      });
    }

    const role = data.user.app_metadata?.role;
    if (!VALID_ROLES.has(role)) {
      return res.status(403).json({
        success: false,
        code: "UNASSIGNED_ROLE",
        message: "Your account does not have authorized JALRAKSHAK governance permissions.",
      });
    }

    // Load officer profile & jurisdictions if tables exist
    const { data: profile, error: profileErr } = await supabase
      .from("officer_profiles")
      .select("*")
      .eq("id", data.user.id)
      .maybeSingle();

    if (!profileErr && profile && profile.status === "Inactive") {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_INACTIVE",
        message: "Your account is currently Inactive. Contact the District Super Admin.",
      });
    }

    const { data: jurisdictions } = await supabase
      .from("officer_jurisdictions")
      .select("*")
      .eq("officer_id", data.user.id);

    const roleMeta = ROLE_METADATA[role] || {};

    req.authUser = data.user;
    req.authRole = role;
    req.authPermissions = getPermissionsForRole(role);
    req.roleMeta = roleMeta;
    req.officerProfile = profile || {
      id: data.user.id,
      full_name: data.user.user_metadata?.full_name || data.user.email,
      email: data.user.email,
      designation: roleMeta.label || "Governance Officer",
      department: "GSDA Nagpur",
      role,
      status: "Active",
    };
    req.officerJurisdictions = Array.isArray(jurisdictions) ? jurisdictions : [];
    req.authToken = token;

    const jwtExpMs = getJwtExpMs(token);
    const cacheExpiry = jwtExpMs
      ? Math.min(nowMs + SESSION_CACHE_TTL_MS, jwtExpMs - 5000)
      : nowMs + SESSION_CACHE_TTL_MS;
    if (cacheExpiry > nowMs) {
      VERIFIED_SESSION_CACHE.set(tokenKey, {
        expiresAtMs: cacheExpiry,
        authUser: req.authUser,
        authRole: req.authRole,
        authPermissions: req.authPermissions,
        roleMeta: req.roleMeta,
        officerProfile: req.officerProfile,
        officerJurisdictions: req.officerJurisdictions,
      });
    }

    return next();
  } catch (err) {
    return res.status(500).json({
      success: false,
      code: "AUTH_VERIFICATION_FAILED",
      message: err.message || "Authentication verification failed.",
    });
  }
}

export function requireSuperAdmin(req, res, next) {
  if (req.authRole !== ROLES.SUPER_ADMIN) {
    recordAuditLog({
      req,
      action: "UNAUTHORIZED_SUPER_ADMIN_ATTEMPT",
      resourceType: "rbac",
      statusCode: 403,
      metadata: { path: req.originalUrl, method: req.method },
    }).catch(() => {});

    return res.status(403).json({
      success: false,
      code: "SUPER_ADMIN_REQUIRED",
      message: "Super Admin authorization required for this operation.",
    });
  }
  return next();
}

export function requireRole(...allowedRoles) {
  const allowedSet = new Set(allowedRoles);
  return function roleGuard(req, res, next) {
    if (!req.authRole || !allowedSet.has(req.authRole)) {
      recordAuditLog({
        req,
        action: "UNAUTHORIZED_ROLE_ATTEMPT",
        resourceType: "rbac",
        statusCode: 403,
        metadata: {
          path: req.originalUrl,
          method: req.method,
          requiredRoles: allowedRoles,
        },
      }).catch(() => {});

      return res.status(403).json({
        success: false,
        code: "FORBIDDEN_ROLE",
        message: `Access denied for role '${req.authRole || "unknown"}'.`,
      });
    }
    return next();
  };
}

export function requirePermission(...requiredPermissions) {
  return function permissionGuard(req, res, next) {
    const missing = requiredPermissions.filter(
      (perm) => !hasPermission(req.authRole, perm)
    );
    if (missing.length > 0) {
      recordAuditLog({
        req,
        action: "UNAUTHORIZED_PERMISSION_ATTEMPT",
        resourceType: "rbac",
        statusCode: 403,
        metadata: {
          path: req.originalUrl,
          method: req.method,
          missingPermissions: missing,
        },
      }).catch(() => {});

      return res.status(403).json({
        success: false,
        code: "INSUFFICIENT_PERMISSIONS",
        message: `Access denied: missing required permission(s): ${missing.join(", ")}.`,
      });
    }
    return next();
  };
}

export function requireAnyPermission(...candidatePermissions) {
  return function anyPermissionGuard(req, res, next) {
    const allowed = candidatePermissions.some((perm) =>
      hasPermission(req.authRole, perm)
    );
    if (!allowed) {
      recordAuditLog({
        req,
        action: "UNAUTHORIZED_PERMISSION_ATTEMPT",
        resourceType: "rbac",
        statusCode: 403,
        metadata: {
          path: req.originalUrl,
          method: req.method,
          requiredAnyOf: candidatePermissions,
        },
      }).catch(() => {});

      return res.status(403).json({
        success: false,
        code: "INSUFFICIENT_PERMISSIONS",
        message: "Access denied: your role does not have permission for this resource.",
      });
    }
    return next();
  };
}

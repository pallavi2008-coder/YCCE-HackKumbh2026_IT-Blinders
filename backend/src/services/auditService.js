import { hasServiceRoleKey, supabase } from "../config/supabase.js";

/**
 * Records a governance/system audit log entry in `public.audit_logs` if available.
 * Never throws so audit failures cannot break primary operations.
 */
export async function recordAuditLog({
  req = null,
  actorUser = null,
  actorRole = null,
  action,
  resourceType,
  resourceId = null,
  statusCode = 200,
  metadata = {},
}) {
  const user = actorUser || req?.authUser || null;
  const role = actorRole || req?.authRole || "anonymous";
  const ipAddress =
    req?.headers?.["x-forwarded-for"]?.toString().split(",")[0].trim() ||
    req?.ip ||
    req?.socket?.remoteAddress ||
    null;

  const entry = {
    actor_id: user?.id || null,
    actor_email: user?.email || null,
    actor_role: role,
    action: String(action || "UNKNOWN_ACTION"),
    resource_type: String(resourceType || "system"),
    resource_id: resourceId ? String(resourceId) : null,
    status_code: Number(statusCode) || 200,
    ip_address: ipAddress,
    metadata: metadata && typeof metadata === "object" ? metadata : {},
    created_at: new Date().toISOString(),
  };

  if (!supabase || !hasServiceRoleKey) {
    return { persisted: false, entry };
  }

  try {
    const { error } = await supabase.from("audit_logs").insert(entry);
    if (error) {
      return { persisted: false, error: error.message, entry };
    }
    return { persisted: true, entry };
  } catch (err) {
    return { persisted: false, error: err.message, entry };
  }
}

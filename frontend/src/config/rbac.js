export const ROLES = {
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  POLICYMAKER: 'policymaker',
  RESEARCHER: 'researcher',
  WATER_MANAGER: 'water_manager',
  FIELD_OFFICER: 'field_officer',
};

export const VALID_ROLES = new Set(Object.values(ROLES));

export const PERMISSIONS = {
  USERS_READ: 'users:read',
  USERS_MANAGE: 'users:manage',
  STATIONS_READ: 'stations:read',
  STATIONS_WRITE: 'stations:write',
  TELEMETRY_READ: 'telemetry:read',
  TELEMETRY_WRITE: 'telemetry:write',
  TELEMETRY_SYNC: 'telemetry:sync',
  HISTORICAL_READ: 'historical:read',
  DATA_QUALITY_READ: 'data_quality:read',
  ANALYTICS_READ: 'analytics:read',
  FORECASTING_READ: 'forecasting:read',
  FORECASTING_REFRESH: 'forecasting:refresh',
  FORECASTING_PROPOSE: 'forecasting:propose',
  ALERTS_READ: 'alerts:read',
  ALERTS_MANAGE: 'alerts:manage',
  INTERVENTIONS_READ: 'interventions:read',
  INTERVENTIONS_CREATE: 'interventions:create',
  INTERVENTIONS_APPROVE: 'interventions:approve',
  INTERVENTIONS_ASSIGN: 'interventions:assign',
  INTERVENTIONS_EXECUTE: 'interventions:execute',
  FIELD_REPORTS_READ: 'field_reports:read',
  FIELD_REPORTS_SUBMIT: 'field_reports:submit',
  FIELD_REPORTS_REVIEW: 'field_reports:review',
  GIS_READ: 'gis:read',
  EXPORTS_READ: 'exports:read',
  POLICY_READ: 'policy:read',
  POLICY_MANAGE: 'policy:manage',
  AUDIT_LOGS_READ: 'audit_logs:read',
};

const ALL_PERMISSIONS = Object.values(PERMISSIONS);

export const ROLE_METADATA = {
  [ROLES.SUPER_ADMIN]: {
    label: 'Super Admin',
    initials: 'SA',
    defaultRoute: '/',
    jurisdictionScoped: false,
  },
  [ROLES.ADMIN]: {
    label: 'Admin Officer',
    initials: 'AO',
    defaultRoute: '/officer-dashboard',
    jurisdictionScoped: true,
  },
  [ROLES.POLICYMAKER]: {
    label: 'Policymaker',
    initials: 'PM',
    defaultRoute: '/policy',
    jurisdictionScoped: false,
  },
  [ROLES.RESEARCHER]: {
    label: 'Researcher',
    initials: 'RS',
    defaultRoute: '/forecasting',
    jurisdictionScoped: false,
  },
  [ROLES.WATER_MANAGER]: {
    label: 'Water Manager',
    initials: 'WM',
    defaultRoute: '/',
    jurisdictionScoped: false,
  },
  [ROLES.FIELD_OFFICER]: {
    label: 'Field Officer',
    initials: 'FO',
    defaultRoute: '/field-reports',
    jurisdictionScoped: true,
  },
};

export const ROLE_PERMISSIONS = {
  [ROLES.SUPER_ADMIN]: ALL_PERMISSIONS,
  [ROLES.ADMIN]: [
    PERMISSIONS.STATIONS_READ,
    PERMISSIONS.STATIONS_WRITE,
    PERMISSIONS.TELEMETRY_READ,
    PERMISSIONS.TELEMETRY_WRITE,
    PERMISSIONS.TELEMETRY_SYNC,
    PERMISSIONS.HISTORICAL_READ,
    PERMISSIONS.DATA_QUALITY_READ,
    PERMISSIONS.ANALYTICS_READ,
    PERMISSIONS.FORECASTING_READ,
    PERMISSIONS.ALERTS_READ,
    PERMISSIONS.ALERTS_MANAGE,
    PERMISSIONS.INTERVENTIONS_READ,
    PERMISSIONS.INTERVENTIONS_EXECUTE,
    PERMISSIONS.FIELD_REPORTS_READ,
    PERMISSIONS.FIELD_REPORTS_SUBMIT,
    PERMISSIONS.FIELD_REPORTS_REVIEW,
    PERMISSIONS.GIS_READ,
    PERMISSIONS.EXPORTS_READ,
    PERMISSIONS.POLICY_READ,
    PERMISSIONS.AUDIT_LOGS_READ,
  ],
  [ROLES.POLICYMAKER]: [
    PERMISSIONS.STATIONS_READ,
    PERMISSIONS.TELEMETRY_READ,
    PERMISSIONS.HISTORICAL_READ,
    PERMISSIONS.DATA_QUALITY_READ,
    PERMISSIONS.ANALYTICS_READ,
    PERMISSIONS.FORECASTING_READ,
    PERMISSIONS.ALERTS_READ,
    PERMISSIONS.INTERVENTIONS_READ,
    PERMISSIONS.INTERVENTIONS_CREATE,
    PERMISSIONS.INTERVENTIONS_APPROVE,
    PERMISSIONS.FIELD_REPORTS_READ,
    PERMISSIONS.GIS_READ,
    PERMISSIONS.EXPORTS_READ,
    PERMISSIONS.POLICY_READ,
    PERMISSIONS.POLICY_MANAGE,
    PERMISSIONS.AUDIT_LOGS_READ,
  ],
  [ROLES.RESEARCHER]: [
    PERMISSIONS.STATIONS_READ,
    PERMISSIONS.TELEMETRY_READ,
    PERMISSIONS.HISTORICAL_READ,
    PERMISSIONS.DATA_QUALITY_READ,
    PERMISSIONS.ANALYTICS_READ,
    PERMISSIONS.FORECASTING_READ,
    PERMISSIONS.ALERTS_READ,
    PERMISSIONS.GIS_READ,
    PERMISSIONS.EXPORTS_READ,
    PERMISSIONS.POLICY_READ,
  ],
  [ROLES.WATER_MANAGER]: [
    PERMISSIONS.USERS_READ,
    PERMISSIONS.STATIONS_READ,
    PERMISSIONS.STATIONS_WRITE,
    PERMISSIONS.TELEMETRY_READ,
    PERMISSIONS.TELEMETRY_WRITE,
    PERMISSIONS.TELEMETRY_SYNC,
    PERMISSIONS.HISTORICAL_READ,
    PERMISSIONS.DATA_QUALITY_READ,
    PERMISSIONS.ANALYTICS_READ,
    PERMISSIONS.FORECASTING_READ,
    PERMISSIONS.FORECASTING_REFRESH,
    PERMISSIONS.FORECASTING_PROPOSE,
    PERMISSIONS.ALERTS_READ,
    PERMISSIONS.ALERTS_MANAGE,
    PERMISSIONS.INTERVENTIONS_READ,
    PERMISSIONS.INTERVENTIONS_CREATE,
    PERMISSIONS.INTERVENTIONS_ASSIGN,
    PERMISSIONS.FIELD_REPORTS_READ,
    PERMISSIONS.FIELD_REPORTS_REVIEW,
    PERMISSIONS.GIS_READ,
    PERMISSIONS.EXPORTS_READ,
    PERMISSIONS.POLICY_READ,
  ],
  [ROLES.FIELD_OFFICER]: [
    PERMISSIONS.STATIONS_READ,
    PERMISSIONS.TELEMETRY_READ,
    PERMISSIONS.TELEMETRY_WRITE,
    PERMISSIONS.FORECASTING_READ,
    PERMISSIONS.ALERTS_READ,
    PERMISSIONS.INTERVENTIONS_READ,
    PERMISSIONS.INTERVENTIONS_EXECUTE,
    PERMISSIONS.FIELD_REPORTS_READ,
    PERMISSIONS.FIELD_REPORTS_SUBMIT,
    PERMISSIONS.GIS_READ,
  ],
};

export function getPermissionsForRole(role) {
  return ROLE_PERMISSIONS[role] || [];
}

export function hasPermission(role, permission) {
  if (!permission) return true;
  return getPermissionsForRole(role).includes(permission);
}

export function getDefaultRouteForRole(role) {
  return ROLE_METADATA[role]?.defaultRoute || '/';
}

export function getRoleLabel(role) {
  return ROLE_METADATA[role]?.label || role || 'User';
}

export function getRoleInitials(role) {
  return ROLE_METADATA[role]?.initials || 'JR';
}

export function isJurisdictionScopedRole(role) {
  return Boolean(ROLE_METADATA[role]?.jurisdictionScoped);
}

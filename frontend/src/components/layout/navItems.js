import {
  LayoutDashboard,
  Map,
  ShieldCheck,
  Droplets,
  TrendingUp,
  BellRing,
  Landmark,
} from 'lucide-react';
import { ROLES } from '../../config/rbac';

/**
 * Scope-Locked 7-Section Primary Navigation for JALRAKSHAK
 * Strictly aligned to the 5 core groundwater intelligence modules and RBAC permissions.
 */
const ALL_SEVEN_NAV_ITEMS = [
  { index: '01', label: 'Overview', path: '/', icon: LayoutDashboard },
  { index: '02', label: 'Groundwater Monitoring & GIS', path: '/monitoring', icon: Map },
  { index: '03', label: 'Data Quality Control', path: '/data-quality', icon: ShieldCheck },
  { index: '04', label: 'Recharge & Extraction Analytics', path: '/analytics', icon: Droplets },
  { index: '05', label: 'Forecasting & Anomalies', path: '/forecasting', icon: TrendingUp },
  { index: '06', label: 'Crisis Decision Support', path: '/crisis-support', icon: BellRing, hasAlertBadge: true },
  { index: '07', label: 'Governance & Reports', path: '/governance', icon: Landmark },
];

export const SUPER_ADMIN_NAV_ITEMS = ALL_SEVEN_NAV_ITEMS;
export const WATER_MANAGER_NAV_ITEMS = ALL_SEVEN_NAV_ITEMS;
export const POLICYMAKER_NAV_ITEMS = ALL_SEVEN_NAV_ITEMS;
export const ADMIN_OFFICER_NAV_ITEMS = ALL_SEVEN_NAV_ITEMS;

export const RESEARCHER_NAV_ITEMS = ALL_SEVEN_NAV_ITEMS.filter((item) =>
  ['/', '/monitoring', '/data-quality', '/analytics', '/forecasting', '/governance'].includes(item.path)
);

export const FIELD_OFFICER_NAV_ITEMS = ALL_SEVEN_NAV_ITEMS.filter((item) =>
  ['/', '/monitoring', '/forecasting', '/crisis-support'].includes(item.path)
);

export function getNavItemsForRole(role) {
  switch (role) {
    case ROLES.SUPER_ADMIN:
      return SUPER_ADMIN_NAV_ITEMS;
    case ROLES.POLICYMAKER:
      return POLICYMAKER_NAV_ITEMS;
    case ROLES.RESEARCHER:
      return RESEARCHER_NAV_ITEMS;
    case ROLES.WATER_MANAGER:
      return WATER_MANAGER_NAV_ITEMS;
    case ROLES.FIELD_OFFICER:
      return FIELD_OFFICER_NAV_ITEMS;
    case ROLES.ADMIN:
    default:
      return ADMIN_OFFICER_NAV_ITEMS;
  }
}

export const NAV_ITEMS = ALL_SEVEN_NAV_ITEMS;

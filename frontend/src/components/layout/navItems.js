import {
  LayoutDashboard,
  Activity,
  Map,
  BellRing,
  ClipboardCheck,
  Users,
  UserCheck,
  TrendingUp,
  MapPin,
  Landmark,
  FileBarChart2,
  ShieldCheck,
  FlaskConical,
} from 'lucide-react';
import { ROLES } from '../../config/rbac';

export const SUPER_ADMIN_NAV_ITEMS = [
  { index: '01', label: 'District Overview', path: '/', icon: LayoutDashboard },
  { index: '02', label: 'Groundwater Monitoring', path: '/monitor', icon: Activity },
  { index: '03', label: 'GIS Intelligence Map', path: '/map', icon: Map },
  { index: '04', label: 'Groundwater Forecasting', path: '/forecasting', icon: TrendingUp },
  { index: '05', label: 'Alerts & Risk Assessment', path: '/alerts', icon: BellRing, hasAlertBadge: true },
  { index: '06', label: 'Action Management', path: '/actions', icon: ClipboardCheck },
  { index: '07', label: 'Field Reports', path: '/field-reports', icon: MapPin },
  { index: '08', label: 'Policy Briefs', path: '/policy', icon: Landmark },
  { index: '09', label: 'Research & Exports', path: '/reports', icon: FileBarChart2 },
  { index: '10', label: 'User & Role Management', path: '/officers', icon: Users },
  { index: '11', label: 'Audit & Governance', path: '/audit-logs', icon: ShieldCheck },
  { index: '12', label: 'Live Evaluation Mode', path: '/evaluation', icon: FlaskConical },
];

export const ADMIN_OFFICER_NAV_ITEMS = [
  { index: '01', label: 'Officer Dashboard', path: '/officer-dashboard', icon: UserCheck },
  { index: '02', label: 'District Overview', path: '/', icon: LayoutDashboard },
  { index: '03', label: 'Groundwater Monitoring', path: '/monitor', icon: Activity },
  { index: '04', label: 'GIS Intelligence Map', path: '/map', icon: Map },
  { index: '05', label: 'Groundwater Forecasting', path: '/forecasting', icon: TrendingUp },
  { index: '06', label: 'Alerts & Risk Assessment', path: '/alerts', icon: BellRing, hasAlertBadge: true },
  { index: '07', label: 'My Assigned Actions', path: '/actions', icon: ClipboardCheck },
  { index: '08', label: 'Field Reports', path: '/field-reports', icon: MapPin },
  { index: '09', label: 'Audit Logs', path: '/audit-logs', icon: ShieldCheck },
];

export const POLICYMAKER_NAV_ITEMS = [
  { index: '01', label: 'Policy & Regional Briefs', path: '/policy', icon: Landmark },
  { index: '02', label: 'District Overview', path: '/', icon: LayoutDashboard },
  { index: '03', label: 'GIS Intelligence Map', path: '/map', icon: Map },
  { index: '04', label: 'Crisis Alerts', path: '/alerts', icon: BellRing, hasAlertBadge: true },
  { index: '05', label: 'Intervention Tracking', path: '/actions', icon: ClipboardCheck },
  { index: '06', label: 'Groundwater Forecasting', path: '/forecasting', icon: TrendingUp },
  { index: '07', label: 'Reports & Exports', path: '/reports', icon: FileBarChart2 },
  { index: '08', label: 'Governance Audit', path: '/audit-logs', icon: ShieldCheck },
];

export const RESEARCHER_NAV_ITEMS = [
  { index: '01', label: 'Groundwater Forecasting', path: '/forecasting', icon: TrendingUp },
  { index: '02', label: 'Research & Exports', path: '/reports', icon: FileBarChart2 },
  { index: '03', label: 'Groundwater Monitoring', path: '/monitor', icon: Activity },
  { index: '04', label: 'GIS Intelligence Map', path: '/map', icon: Map },
  { index: '05', label: 'District Overview', path: '/', icon: LayoutDashboard },
  { index: '06', label: 'Live Evaluation Mode', path: '/evaluation', icon: FlaskConical },
];

export const WATER_MANAGER_NAV_ITEMS = [
  { index: '01', label: 'District Overview', path: '/', icon: LayoutDashboard },
  { index: '02', label: 'Groundwater Monitoring', path: '/monitor', icon: Activity },
  { index: '03', label: 'GIS Intelligence Map', path: '/map', icon: Map },
  { index: '04', label: 'Groundwater Forecasting', path: '/forecasting', icon: TrendingUp },
  { index: '05', label: 'Operational Alerts', path: '/alerts', icon: BellRing, hasAlertBadge: true },
  { index: '06', label: 'Intervention Management', path: '/actions', icon: ClipboardCheck },
  { index: '07', label: 'Field Reports Review', path: '/field-reports', icon: MapPin },
  { index: '08', label: 'Reports & Exports', path: '/reports', icon: FileBarChart2 },
  { index: '09', label: 'Live Evaluation Mode', path: '/evaluation', icon: FlaskConical },
];

export const FIELD_OFFICER_NAV_ITEMS = [
  { index: '01', label: 'Field Reports', path: '/field-reports', icon: MapPin },
  { index: '02', label: 'Officer Dashboard', path: '/officer-dashboard', icon: UserCheck },
  { index: '03', label: 'My Assigned Actions', path: '/actions', icon: ClipboardCheck },
  { index: '04', label: 'Assigned Stations', path: '/monitor', icon: Activity },
  { index: '05', label: 'GIS Map (Scoped)', path: '/map', icon: Map },
  { index: '06', label: 'Station Alerts', path: '/alerts', icon: BellRing, hasAlertBadge: true },
];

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

export const NAV_ITEMS = SUPER_ADMIN_NAV_ITEMS;

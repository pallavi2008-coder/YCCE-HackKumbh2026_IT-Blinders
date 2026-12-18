import {
  LayoutDashboard,
  Activity,
  Map as MapIcon,
  TrendingUp,
  BellRing,
  ShieldCheck,
  Database,
  FileBarChart2,
} from 'lucide-react';

export const NAV_ITEMS = [
  { index: '01', label: 'Command Overview', path: '/', icon: LayoutDashboard },
  { index: '02', label: 'Groundwater Monitor', path: '/monitor', icon: Activity },
  { index: '03', label: 'Intelligence Map', path: '/map', icon: MapIcon },
  { index: '04', label: 'Predictive Analytics', path: '/analytics', icon: TrendingUp },
  { index: '05', label: 'Crisis & Alerts', path: '/alerts', icon: BellRing, hasAlertBadge: true },
  { index: '06', label: 'Decision Support', path: '/decisions', icon: ShieldCheck },
  { index: '07', label: 'Station Directory', path: '/stations', icon: Database },
  { index: '08', label: 'Reports & Data', path: '/reports', icon: FileBarChart2 },
];

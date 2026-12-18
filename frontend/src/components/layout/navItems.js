import {
  LayoutDashboard,
  Activity,
  FlaskConical,
  BellRing,
  ClipboardCheck,
} from 'lucide-react';

export const NAV_ITEMS = [
  { index: '01', label: 'District Overview', path: '/', icon: LayoutDashboard },
  { index: '02', label: 'Groundwater Monitoring', path: '/monitor', icon: Activity },
  { index: '03', label: 'Water Quality & Pollution', path: '/water-quality', icon: FlaskConical },
  { index: '04', label: 'Alerts & Risk Assessment', path: '/alerts', icon: BellRing, hasAlertBadge: true },
  { index: '05', label: 'Action Management', path: '/actions', icon: ClipboardCheck },
];

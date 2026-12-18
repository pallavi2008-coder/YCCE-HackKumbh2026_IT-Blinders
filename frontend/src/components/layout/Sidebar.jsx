import { NavLink } from 'react-router-dom';
import {
  Droplets,
  ChevronLeft,
  ChevronRight,
  Settings,
  LogOut,
} from 'lucide-react';
import { getNavItemsForRole } from './navItems';
import { getRoleInitials, getRoleLabel } from '../../config/rbac';
import { useJalrakshakData } from '../../hooks/useJalrakshakData';
import { formatDateTime } from '../../utils/groundwaterUtils';

export function Sidebar({ collapsed, onToggleCollapse, mobileOpen, onCloseMobile }) {
  const {
    summary,
    backendHealth,
    supabaseHealth,
    provenance,
    setSettingsOpen,
    userRole,
    officerProfile,
    signOut,
  } = useJalrakshakData();

  const navItems = getNavItemsForRole(userRole);
  const roleLabel = getRoleLabel(userRole);
  const roleInitials = getRoleInitials(userRole);
  const displayName = officerProfile?.full_name || 'District Cell · Nagpur';

  return (
    <aside className={`jr-sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
      {/* Brand */}
      <div className="jr-sidebar-brand">
        <div className="jr-brand-mark">
          <div className="jr-brand-icon">
            <Droplets size={18} />
          </div>
          {!collapsed && (
            <div className="jr-brand-text">
              <span className="jr-brand-title">JALRAKSHAK</span>
              <span className="jr-brand-subtitle">Groundwater Intelligence</span>
            </div>
          )}
        </div>
        <button
          className="jr-collapse-btn"
          onClick={onToggleCollapse}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label="Toggle sidebar width"
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>
      </div>

      {/* Navigation */}
      <nav className="jr-nav-section" aria-label="Primary navigation">
        {!collapsed && <div className="jr-nav-label">District Portal</div>}
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              onClick={onCloseMobile}
              className={({ isActive }) => `jr-nav-item ${isActive ? 'active' : ''}`}
              title={collapsed ? `${item.index} — ${item.label}` : undefined}
            >
              {!collapsed && <span className="jr-nav-index">{item.index}</span>}
              <Icon size={16} className="jr-nav-icon" style={{ flexShrink: 0 }} />
              {!collapsed && (
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {item.label}
                </span>
              )}
              {!collapsed && item.hasAlertBadge && summary?.activeAlertsCount > 0 && (
                <span className="jr-nav-badge">{summary.activeAlertsCount}</span>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Footer: System Health, Sync Status, Profile, Settings */}
      <div className="jr-sidebar-footer">
        {!collapsed && (
          <div className="jr-health-card">
            <div className="jr-health-row">
              <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Data Source</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: supabaseHealth?.online ? 'var(--status-safe)' : 'var(--status-moderate)' }}>
                <span className={`jr-status-dot ${supabaseHealth?.online ? 'safe' : 'moderate'}`} />
                {supabaseHealth?.online ? 'Supabase Live' : backendHealth?.online ? 'API Online' : 'Demo Mode'}
              </span>
            </div>
            <div className="jr-health-row">
              <span>Telemetry Coverage</span>
              <span className="mono tabular-nums" style={{ color: 'var(--accent-primary)' }}>
                {summary ? `${summary.dataCoveragePct}%` : '—'}
              </span>
            </div>
            <div className="jr-health-row">
              <span>Last Sync</span>
              <span className="tabular-nums" style={{ fontSize: 10.5 }}>
                {provenance ? formatDateTime(provenance.lastSyncIso).split(',')[1] || '11:45' : '—'}
              </span>
            </div>
          </div>
        )}

        <div className="jr-profile-row" style={{ justifyContent: collapsed ? 'center' : 'space-between' }}>
          {!collapsed && (
            <div className="jr-profile-info">
              <div className="jr-avatar">{roleInitials}</div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {displayName}
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{roleLabel}</div>
              </div>
            </div>
          )}
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              className="jr-icon-btn"
              onClick={() => setSettingsOpen(true)}
              title="Platform Settings & Password"
              aria-label="Open platform settings"
            >
              <Settings size={15} />
            </button>
            {!collapsed && (
              <button
                className="jr-icon-btn"
                onClick={signOut}
                title="Sign Out"
                aria-label="Sign out"
              >
                <LogOut size={15} />
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}

import { useState, useMemo, useRef, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  MapPin,
  Radio,
  Clock,
  Search,
  Bell,
  RefreshCw,
  Menu,
  AlertTriangle,
  LogOut,
} from 'lucide-react';
import { getNavItemsForRole } from './navItems';
import { getRoleLabel } from '../../config/rbac';
import { useJalrakshakData } from '../../hooks/useJalrakshakData';
import { formatDateTime } from '../../utils/groundwaterUtils';
import { StatusBadge } from '../ui/StatusBadge';

export function TopHeader({ onOpenMobileSidebar }) {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    stations,
    alerts,
    backendHealth,
    supabaseHealth,
    provenance,
    refreshData,
    loading,
    openStationDrawer,
    userRole,
    signOut,
  } = useJalrakshakData();

  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const searchRef = useRef(null);
  const notifRef = useRef(null);

  const navList = getNavItemsForRole(userRole);
  const currentNav =
    navList.find((item) =>
      item.path === '/' ? location.pathname === '/' : location.pathname.startsWith(item.path)
    ) || navList[0];

  const activeAlerts = useMemo(
    () => alerts.filter((a) => a.status !== 'Resolved'),
    [alerts]
  );

  const matchingStations = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return stations
      .filter(
        (s) =>
          s.id.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.tehsil.toLowerCase().includes(q) ||
          s.location.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [query, stations]);

  useEffect(() => {
    function handleOutside(e) {
      if (searchRef.current && !searchRef.current.contains(e.target)) setSearchOpen(false);
      if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  return (
    <header className="jr-topbar">
      <div className="jr-topbar-left">
        <button
          className="jr-mobile-menu-btn"
          onClick={onOpenMobileSidebar}
          aria-label="Open navigation menu"
        >
          <Menu size={17} />
        </button>

        <div className="jr-page-title-block">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="mono" style={{ fontSize: 11, color: 'var(--accent-primary)', fontWeight: 600 }}>
              {currentNav.index}
            </span>
            <h2 className="jr-page-title">{currentNav.label}</h2>
          </div>
        </div>

        <div className="jr-topbar-meta">
          <span className="jr-meta-chip">
            <MapPin size={12} color="var(--accent-primary)" />
            Nagpur District, MH
          </span>
          <span className="jr-meta-chip">
            <Radio size={12} color="var(--accent-secondary)" />
            {provenance?.mode === 'SUPABASE_LIVE' ? 'Supabase Live DWLR' : 'DWLR Demo Telemetry'}
          </span>
          <span className="jr-meta-chip tabular-nums">
            <Clock size={12} color="var(--text-muted)" />
            Sync: {provenance ? formatDateTime(provenance.lastSyncIso) : '—'}
          </span>
        </div>
      </div>

      <div className="jr-topbar-right">
        {/* Global Station Search */}
        <div className="jr-search-box" ref={searchRef}>
          <Search size={13} className="jr-search-icon" />
          <input
            type="text"
            className="jr-search-input"
            placeholder="Search DWLR station or tehsil..."
            value={query}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchOpen(true);
            }}
            aria-label="Search monitoring stations"
          />
          {searchOpen && query.trim().length > 0 && (
            <div className="jr-search-dropdown">
              {matchingStations.length === 0 ? (
                <div style={{ padding: 12, fontSize: 12, color: 'var(--text-muted)' }}>
                  No stations matching "{query}"
                </div>
              ) : (
                matchingStations.map((st) => (
                  <button
                    key={st.id}
                    onClick={() => {
                      openStationDrawer(st.id);
                      setSearchOpen(false);
                      setQuery('');
                    }}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      background: 'transparent',
                      border: 'none',
                      borderBottom: '1px solid var(--border-subtle)',
                      padding: '9px 12px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
                        {st.name}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        <span className="mono">{st.id}</span> · {st.tehsil} · {st.currentLevelM} m bgl
                      </div>
                    </div>
                    <StatusBadge status={st.risk} label={st.risk} />
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Manual Sync */}
        <button
          className="jr-icon-btn"
          onClick={refreshData}
          title="Refresh telemetry & backend health"
          aria-label="Refresh telemetry"
        >
          <RefreshCw size={15} className={loading ? 'jr-spin' : ''} />
        </button>

        {/* Notification Centre */}
        <div style={{ position: 'relative' }} ref={notifRef}>
          <button
            className="jr-icon-btn"
            onClick={() => setNotifOpen((v) => !v)}
            title="Active Crisis Alerts"
            aria-label="Notifications"
          >
            <Bell size={15} />
            {activeAlerts.length > 0 && (
              <span className="jr-notif-count">{activeAlerts.length}</span>
            )}
          </button>

          {notifOpen && (
            <div
              className="jr-search-dropdown"
              style={{ right: 0, left: 'auto', width: 340, maxHeight: 380 }}
            >
              <div
                style={{
                  padding: '10px 12px',
                  borderBottom: '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 700 }}>Notification Centre</span>
                <button
                  className="jr-btn sm"
                  onClick={() => {
                    setNotifOpen(false);
                    navigate('/alerts');
                  }}
                >
                  Open Alerts Console
                </button>
              </div>
              {activeAlerts.slice(0, 5).map((alert) => (
                <div
                  key={alert.id}
                  onClick={() => {
                    setNotifOpen(false);
                    openStationDrawer(alert.stationId);
                  }}
                  style={{
                    padding: '10px 12px',
                    borderBottom: '1px solid var(--border-subtle)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 600 }}>
                      <AlertTriangle
                        size={12}
                        color={alert.severity === 'critical' ? 'var(--status-critical)' : 'var(--status-moderate)'}
                      />
                      {alert.stationId}
                    </span>
                    <StatusBadge status={alert.severity} label={alert.severity} />
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-primary)' }}>{alert.title}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{alert.stationName}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* System Connection Indicator */}
        <div
          className="jr-meta-chip"
          style={{
            borderColor: supabaseHealth?.online || backendHealth?.online ? 'var(--status-safe-border)' : 'var(--status-moderate-border)',
            color: supabaseHealth?.online || backendHealth?.online ? 'var(--status-safe)' : 'var(--status-moderate)',
          }}
          title={supabaseHealth?.message || backendHealth?.message || 'Checking connection'}
        >
          <span className={`jr-status-dot ${supabaseHealth?.online || backendHealth?.online ? 'safe' : 'moderate'}`} />
          <span>{getRoleLabel(userRole)}</span>
        </div>

        <button
          className="jr-icon-btn"
          onClick={signOut}
          title="Sign Out"
          aria-label="Sign Out"
        >
          <LogOut size={15} />
        </button>
      </div>
    </header>
  );
}

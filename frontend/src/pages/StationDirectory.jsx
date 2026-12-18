import { useState, useMemo } from 'react';
import { Search, Database, MapPin, Eye } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState, ErrorState, EmptyState } from '../components/ui/States';
import { formatDateTime, getRiskLabel } from '../utils/groundwaterUtils';

export function StationDirectory() {
  const { loading, error, refreshData, stations, openStationDrawer } = useJalrakshakData();
  const [query, setQuery] = useState('');
  const [tehsilFilter, setTehsilFilter] = useState('all');
  const [riskFilter, setRiskFilter] = useState('all');
  const [sensorFilter, setSensorFilter] = useState('all');

  const tehsils = useMemo(
    () => Array.from(new Set(stations.map((s) => s.tehsil))).sort(),
    [stations]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return stations.filter((s) => {
      const matchQuery =
        !q ||
        s.id.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.aquiferType.toLowerCase().includes(q) ||
        s.zone.toLowerCase().includes(q);
      const matchTehsil = tehsilFilter === 'all' || s.tehsil === tehsilFilter;
      const matchRisk = riskFilter === 'all' || s.risk === riskFilter;
      const matchSensor = sensorFilter === 'all' || s.sensorStatus === sensorFilter;
      return matchQuery && matchTehsil && matchRisk && matchSensor;
    });
  }, [stations, query, tehsilFilter, riskFilter, sensorFilter]);

  if (loading && stations.length === 0) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={refreshData} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h1 style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Database size={16} color="var(--accent-primary)" />
              Nagpur DWLR Station Directory
            </h1>
            <p className="jr-panel-subtitle">
              Complete piezometer registry with hydrogeological unit, threshold calibration, coordinates, and telemetry freshness
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', width: 220 }}>
              <Search size={13} className="jr-search-icon" />
              <input
                type="text"
                className="jr-search-input"
                placeholder="Search station or aquifer..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <select className="jr-select" value={tehsilFilter} onChange={(e) => setTehsilFilter(e.target.value)}>
              <option value="all">All Tehsils</option>
              {tehsils.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>

            <select className="jr-select" value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)}>
              <option value="all">All Risk Tiers</option>
              <option value="critical">Critical</option>
              <option value="moderate">Moderate Risk</option>
              <option value="safe">Safe</option>
            </select>

            <select className="jr-select" value={sensorFilter} onChange={(e) => setSensorFilter(e.target.value)}>
              <option value="all">All Telemetry</option>
              <option value="online">Online</option>
              <option value="delayed">Delayed</option>
            </select>
          </div>
        </div>

        <div className="jr-panel-body">
          {filtered.length === 0 ? (
            <EmptyState />
          ) : (
            <div className="jr-grid-3">
              {filtered.map((st) => (
                <div
                  key={st.id}
                  className="jr-panel-elevated"
                  style={{
                    padding: 15,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    borderColor:
                      st.risk === 'critical'
                        ? 'var(--status-critical-border)'
                        : st.risk === 'moderate'
                          ? 'var(--status-moderate-border)'
                          : 'var(--border-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="mono" style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent-primary)' }}>
                      {st.id}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <StatusBadge status={st.sensorStatus} label={st.sensorStatus} />
                      <StatusBadge status={st.risk} label={getRiskLabel(st.risk)} />
                    </div>
                  </div>

                  <div>
                    <h3 style={{ fontSize: 14.5, fontWeight: 700 }}>{st.name}</h3>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                      <MapPin size={11} /> {st.location} · {st.tehsil}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 11.5, background: 'var(--bg-card)', padding: 10, borderRadius: 4, border: '1px solid var(--border-subtle)' }}>
                    <div>
                      <span style={{ color: 'var(--text-muted)', fontSize: 10, display: 'block' }}>Water Depth</span>
                      <strong className="tabular-nums">{st.currentLevelM} m bgl</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)', fontSize: 10, display: 'block' }}>Critical Limit</span>
                      <strong className="tabular-nums">{st.criticalThresholdM} m bgl</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)', fontSize: 10, display: 'block' }}>Aquifer</span>
                      <span>{st.aquiferType.split('(')[0].trim()}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)', fontSize: 10, display: 'block' }}>Freshness / Integrity</span>
                      <span className="tabular-nums">{st.reliabilityPct}%</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto' }}>
                    <span className="tabular-nums" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {formatDateTime(st.lastMeasurement)}
                    </span>
                    <button className="jr-btn sm primary" onClick={() => openStationDrawer(st.id)}>
                      <Eye size={12} /> Inspect
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

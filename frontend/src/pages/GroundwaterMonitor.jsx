import { useState, useMemo } from 'react';
import { Search, ArrowUpDown, TrendingDown, TrendingUp, Minus, Eye } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ExplainableRiskCard } from '../components/ui/ExplainableRiskCard';
import { CrisisTimeline } from '../components/ui/CrisisTimeline';
import { LoadingState, ErrorState, EmptyState } from '../components/ui/States';
import { GroundwaterTrendChart } from '../components/charts/GroundwaterTrendChart';
import { formatDateTime, getRiskLabel, getTrendLabel } from '../utils/groundwaterUtils';

export function GroundwaterMonitor() {
  const { loading, error, refreshData, stations, openStationDrawer } = useJalrakshakData();
  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState('all');
  const [sortBy, setSortBy] = useState('currentLevelM');
  const [sortDir, setSortDir] = useState('desc');
  const [selectedId, setSelectedId] = useState('DWLR-NGP-01');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stations
      .filter((s) => {
        const matchRisk = riskFilter === 'all' || s.risk === riskFilter;
        const matchQuery =
          !q ||
          s.id.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.tehsil.toLowerCase().includes(q) ||
          s.location.toLowerCase().includes(q);
        return matchRisk && matchQuery;
      })
      .sort((a, b) => {
        const va = a[sortBy];
        const vb = b[sortBy];
        if (typeof va === 'number' && typeof vb === 'number') {
          return sortDir === 'asc' ? va - vb : vb - va;
        }
        return sortDir === 'asc'
          ? String(va).localeCompare(String(vb))
          : String(vb).localeCompare(String(va));
      });
  }, [stations, search, riskFilter, sortBy, sortDir]);

  const selectedStation = useMemo(
    () => stations.find((s) => s.id === selectedId) || filtered[0] || null,
    [stations, selectedId, filtered]
  );

  function handleSort(field) {
    if (sortBy === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir('desc');
    }
  }

  if (loading && stations.length === 0) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={refreshData} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Filter Bar */}
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h1 style={{ fontSize: 16, fontWeight: 700 }}>DWLR Groundwater Monitor</h1>
            <p className="jr-panel-subtitle">
              Real-time observation table across {stations.length} Nagpur District piezometers — click a row for detailed station view
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', width: 240 }}>
              <Search size={13} className="jr-search-icon" />
              <input
                type="text"
                className="jr-search-input"
                placeholder="Filter by ID, station, tehsil..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="jr-filter-group">
              {['all', 'critical', 'moderate', 'safe'].map((r) => (
                <button
                  key={r}
                  className={`jr-filter-pill ${riskFilter === r ? 'active' : ''}`}
                  onClick={() => setRiskFilter(r)}
                >
                  {r.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="jr-table-wrap">
          {filtered.length === 0 ? (
            <EmptyState />
          ) : (
            <table className="jr-table">
              <thead>
                <tr>
                  <th onClick={() => handleSort('id')} style={{ cursor: 'pointer' }}>
                    Station ID <ArrowUpDown size={11} style={{ verticalAlign: 'middle' }} />
                  </th>
                  <th onClick={() => handleSort('name')} style={{ cursor: 'pointer' }}>Station Name</th>
                  <th>Location / Tehsil</th>
                  <th onClick={() => handleSort('currentLevelM')} style={{ cursor: 'pointer' }}>
                    Water Depth (m bgl) <ArrowUpDown size={11} style={{ verticalAlign: 'middle' }} />
                  </th>
                  <th onClick={() => handleSort('change30dM')} style={{ cursor: 'pointer' }}>
                    30d Shift <ArrowUpDown size={11} style={{ verticalAlign: 'middle' }} />
                  </th>
                  <th>Risk Category</th>
                  <th>Trend Indicator</th>
                  <th>Last Measurement</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((st) => {
                  const isSelected = selectedStation?.id === st.id;
                  const TrendIcon =
                    st.trend === 'rising' ? TrendingUp : st.trend === 'stable' ? Minus : TrendingDown;
                  const trendColor =
                    st.trend === 'rapid_decline'
                      ? 'var(--status-critical)'
                      : st.trend === 'declining'
                        ? 'var(--status-moderate)'
                        : st.trend === 'rising'
                          ? 'var(--status-safe)'
                          : 'var(--text-secondary)';

                  return (
                    <tr
                      key={st.id}
                      className={isSelected ? 'selected' : ''}
                      onClick={() => setSelectedId(st.id)}
                    >
                      <td className="mono" style={{ fontWeight: 600, color: 'var(--accent-primary)' }}>{st.id}</td>
                      <td style={{ fontWeight: 600 }}>{st.name}</td>
                      <td style={{ color: 'var(--text-secondary)' }}>
                        {st.location} <span style={{ color: 'var(--text-muted)' }}>· {st.tehsil}</span>
                      </td>
                      <td className="mono tabular-nums" style={{ fontWeight: 700 }}>
                        {st.currentLevelM.toFixed(1)} m
                      </td>
                      <td
                        className="mono tabular-nums"
                        style={{
                          fontWeight: 600,
                          color: st.change30dM > 0.5 ? 'var(--status-critical)' : st.change30dM < 0 ? 'var(--status-safe)' : 'var(--text-secondary)',
                        }}
                      >
                        {st.change30dM >= 0 ? `+${st.change30dM.toFixed(2)}` : st.change30dM.toFixed(2)} m
                      </td>
                      <td>
                        <StatusBadge status={st.risk} label={getRiskLabel(st.risk)} />
                      </td>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: trendColor, fontSize: 12, fontWeight: 500 }}>
                          <TrendIcon size={13} /> {getTrendLabel(st.trend)}
                        </span>
                      </td>
                      <td className="tabular-nums" style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                        {formatDateTime(st.lastMeasurement)}
                      </td>
                      <td>
                        <button
                          className="jr-btn sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            openStationDrawer(st.id);
                          }}
                        >
                          <Eye size={12} /> Drawer
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Detailed Inline Station Inspector */}
      {selectedStation && (
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-primary)' }}>
                  {selectedStation.id}
                </span>
                <h3 style={{ fontSize: 15, fontWeight: 700 }}>{selectedStation.name} — Detailed Station View</h3>
                <StatusBadge status={selectedStation.risk} label={getRiskLabel(selectedStation.risk)} />
              </div>
              <p className="jr-panel-subtitle">
                {selectedStation.location} · {selectedStation.aquiferType} · Well Depth: {selectedStation.wellDepthM} m
              </p>
            </div>
          </div>

          <div className="jr-panel-body jr-grid-2">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="jr-panel-elevated" style={{ padding: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
                  30-Day Observed & 90-Day Forecast Profile
                </div>
                <GroundwaterTrendChart
                  data={selectedStation.series.filter((p) => p.daysFromNow >= -30)}
                  height={235}
                />
              </div>
              <CrisisTimeline station={selectedStation} />
            </div>

            <ExplainableRiskCard station={selectedStation} />
          </div>
        </div>
      )}
    </div>
  );
}

import { useState, useMemo, useEffect } from 'react';
import {
  Search,
  ArrowUpDown,
  TrendingDown,
  TrendingUp,
  Minus,
  Eye,
  ShieldCheck,
  CloudRain,
  Database,
} from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { PERMISSIONS } from '../config/rbac';
import {
  fetchDataSourcesHealth,
  fetchStationIntelligence,
} from '../services/intelligenceService';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ExplainableRiskCard } from '../components/ui/ExplainableRiskCard';
import { CrisisTimeline } from '../components/ui/CrisisTimeline';
import { LoadingState, ErrorState, EmptyState } from '../components/ui/States';
import { GroundwaterTrendChart } from '../components/charts/GroundwaterTrendChart';
import { formatDateTime, getRiskLabel, getTrendLabel } from '../utils/groundwaterUtils';

export function GroundwaterMonitor() {
  const { loading, error, refreshData, stations, openStationDrawer, session, can, provenance } =
    useJalrakshakData();
  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState('all');
  const [sortBy, setSortBy] = useState('currentLevelM');
  const [sortDir, setSortDir] = useState('desc');
  const [selectedId, setSelectedId] = useState('DWLR-NGP-01');
  const [sourcesHealth, setSourcesHealth] = useState(null);
  const [stationIntel, setStationIntel] = useState(null);
  const [intelLoading, setIntelLoading] = useState(false);

  const canReadAnalytics = can(PERMISSIONS.ANALYTICS_READ);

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

  useEffect(() => {
    if (!session?.access_token || !canReadAnalytics) return undefined;
    let active = true;
    fetchDataSourcesHealth(session.access_token)
      .then((res) => {
        if (active) setSourcesHealth(res.sources || null);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [session, canReadAnalytics]);

  useEffect(() => {
    if (!session?.access_token || !canReadAnalytics || !selectedStation?.id) return undefined;
    let active = true;
    fetchStationIntelligence(selectedStation.id, session.access_token)
      .then((res) => {
        if (active) setStationIntel(res);
      })
      .catch(() => {
        if (active) setStationIntel(null);
      })
      .finally(() => {
        if (active) setIntelLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session, canReadAnalytics, selectedStation?.id]);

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
      {/* Live Data Source, Freshness & Meteorological Health Strip */}
      <div
        className="jr-panel"
        style={{
          padding: '12px 16px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Database size={12} color="var(--accent-primary)" /> Telemetry Provenance
          </span>
          <span style={{ fontSize: 12.5, fontWeight: 700 }}>
            {provenance?.dataSourceType || (provenance?.mode === 'SUPABASE_LIVE' ? 'LIVE_EXTERNAL' : 'SIMULATED_DEMO')}
          </span>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            {sourcesHealth?.supabaseCore?.latestReadingUtc
              ? `Latest UTC: ${formatDateTime(sourcesHealth.supabaseCore.latestReadingUtc)} (${sourcesHealth.supabaseCore.freshnessStatus})`
              : provenance?.label || 'Checking freshness...'}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <CloudRain size={12} color="var(--accent-primary)" /> Nagpur Rainfall (Open-Meteo)
          </span>
          <span style={{ fontSize: 12.5, fontWeight: 700 }}>
            {sourcesHealth?.openMeteoWeather?.online
              ? `${sourcesHealth.openMeteoWeather.rainfall7dMm ?? 0} mm (7d) · LIVE_EXTERNAL`
              : sourcesHealth
                ? 'UNAVAILABLE'
                : 'Checking...'}
          </span>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            {sourcesHealth?.openMeteoWeather?.online
              ? `Retrieved: ${formatDateTime(sourcesHealth.openMeteoWeather.retrievedAt)}`
              : sourcesHealth?.openMeteoWeather?.error || 'Live Open-Meteo source'}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <ShieldCheck size={12} color="var(--accent-primary)" /> Persistence Status
          </span>
          <span style={{ fontSize: 12.5, fontWeight: 700 }}>
            {sourcesHealth?.governanceTablesMigration?.ready
              ? 'Full Durable Persistence'
              : 'Core Persisted · QC Live Computed'}
          </span>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            {sourcesHealth?.supabaseCore?.totalReadings
              ? `${sourcesHealth.supabaseCore.totalReadings} readings in Supabase`
              : 'Supabase Core Connected'}
          </span>
        </div>
      </div>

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
                      onClick={() => {
                        setIntelLoading(true);
                        setSelectedId(st.id);
                      }}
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

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <ExplainableRiskCard station={selectedStation} />

              {/* Master Prompt 02: Real Backend Sensor QC, Depletion Discrimination & Rainfall Context */}
              {canReadAnalytics && (
                <div className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <span style={{ fontSize: 13, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <ShieldCheck size={14} color="var(--accent-primary)" />
                      Sensor QC & Depletion Discrimination
                    </span>
                    {stationIntel?.conditionAssessment && (
                      <StatusBadge
                        status={
                          stationIntel.conditionAssessment.classification === 'GENUINE_DEPLETION'
                            ? 'critical'
                            : stationIntel.conditionAssessment.classification === 'SENSOR_FAILURE'
                              ? 'moderate'
                              : stationIntel.conditionAssessment.classification === 'UNCONFIRMED'
                                ? 'demo'
                                : 'safe'
                        }
                        label={stationIntel.conditionAssessment.classification}
                      />
                    )}
                  </div>

                  {intelLoading && !stationIntel ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Running Sensor QC & analytics...</div>
                  ) : stationIntel ? (
                    <>
                      <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
                        {stationIntel.conditionAssessment?.explanation}
                      </p>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))', gap: 8, fontSize: 11.5 }}>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>QC Quality</div>
                          <strong className="mono">{stationIntel.sensorQuality?.qualityScorePct}%</strong>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Valid / Unconf.</div>
                          <strong className="mono">
                            {(stationIntel.sensorQuality?.counts?.VALID || 0) +
                              (stationIntel.sensorQuality?.counts?.UNCONFIRMED || 0)}
                          </strong>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Suspect / Invalid</div>
                          <strong className="mono">
                            {stationIntel.sensorQuality?.counts?.SUSPECT || 0} / {stationIntel.sensorQuality?.counts?.INVALID || 0}
                          </strong>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Confidence</div>
                          <strong className="mono">
                            {Math.round((stationIntel.conditionAssessment?.confidenceScore || 0) * 100)}%
                          </strong>
                        </div>
                      </div>

                      <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8, fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <div>
                          <strong>Convention:</strong>{' '}
                          <code className="mono">{stationIntel.provenance?.seriesMeasurementConvention}</code> ·{' '}
                          <strong>Source:</strong> {stationIntel.provenance?.dataSourceType}
                        </div>
                        <div>
                          <strong>Rainfall (30d):</strong>{' '}
                          {stationIntel.metrics?.rainfallCorrelation?.rainfall30dMm !== null
                            ? `${stationIntel.metrics.rainfallCorrelation.rainfall30dMm} mm (${stationIntel.metrics.rainfallCorrelation.precipitationTrend})`
                            : 'UNAVAILABLE'}{' '}
                          · <strong>Correlation (r):</strong>{' '}
                          {stationIntel.metrics?.rainfallCorrelation?.pearsonR ?? 'Insufficient overlap'}
                        </div>
                        <div>
                          <strong>Observed Recharge:</strong>{' '}
                          {stationIntel.metrics?.rechargeIndicator?.observedStatus}
                        </div>
                      </div>
                    </>
                  ) : (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Select a station to inspect live Sensor QC and meteorological context.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

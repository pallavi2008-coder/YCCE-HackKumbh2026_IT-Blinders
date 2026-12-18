import { useState, useMemo } from 'react';
import {
  Radio,
  ShieldCheck,
  AlertTriangle,
  AlertOctagon,
  Droplets,
  BellRing,
  MapPin,
  TrendingUp,
  Eye,
  Lightbulb,
} from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { getTrendSeriesForScope, deriveIntelligenceInsights } from '../services/monitoringService';
import { KpiCard } from '../components/ui/KpiCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState, ErrorState } from '../components/ui/States';
import { NagpurIntelligenceMap } from '../components/map/NagpurIntelligenceMap';
import { GroundwaterTrendChart } from '../components/charts/GroundwaterTrendChart';
import { RiskDistributionChart } from '../components/charts/RiskDistributionChart';
import { DecisionEnginePanel } from '../components/decisions/DecisionEnginePanel';
import { AlertDetailModal } from '../components/alerts/AlertDetailModal';
import { formatDateTime, getRiskLabel, getTrendLabel } from '../utils/groundwaterUtils';

export function CommandOverview() {
  const {
    loading,
    error,
    refreshData,
    stations,
    summary,
    provenance,
    alerts,
    updateAlertStatus,
    decisions,
    openStationDrawer,
    preferences,
  } = useJalrakshakData();

  const [selectedMapStationId, setSelectedMapStationId] = useState('DWLR-NGP-01');
  const [trendScope, setTrendScope] = useState('REGIONAL_AVG');
  const [horizonKey, setHorizonKey] = useState('30D');
  const [activeAlertModal, setActiveAlertModal] = useState(null);

  const selectedStation = useMemo(
    () => stations.find((s) => s.id === selectedMapStationId) || stations[0] || null,
    [stations, selectedMapStationId]
  );

  const trendSeries = useMemo(
    () => getTrendSeriesForScope(stations, trendScope, horizonKey),
    [stations, trendScope, horizonKey]
  );

  const insights = useMemo(() => deriveIntelligenceInsights(stations), [stations]);

  const activeAlerts = useMemo(
    () => alerts.filter((a) => a.status !== 'Resolved'),
    [alerts]
  );

  if (loading && !summary) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={refreshData} />;
  if (!summary) return null;

  const selectedStationAlert = selectedStation
    ? activeAlerts.find((a) => a.stationId === selectedStation.id)
    : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* SECTION A — COMMAND STATUS */}
      <section className="jr-command-banner">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="jr-command-heading">NAGPUR GROUNDWATER INTELLIGENCE</h1>
            <StatusBadge status="demo" label={provenance?.label || 'Demonstration Data'} />
          </div>
          <p className="jr-command-sub">
            Regional groundwater monitoring and crisis assessment across Nagpur District DWLR piezometer network.
          </p>
        </div>

        <div className="jr-status-strip">
          <div className="jr-status-item">
            <span className="jr-status-item-label">Operational Status</span>
            <span className="jr-status-item-value" style={{ color: 'var(--status-moderate)' }}>
              <span className="jr-status-dot moderate" />
              {summary.operationalStatus}
            </span>
          </div>
          <div className="jr-status-item">
            <span className="jr-status-item-label">Reporting Stations</span>
            <span className="jr-status-item-value tabular-nums">
              {summary.onlineCount} / {summary.totalStations} Online
            </span>
          </div>
          <div className="jr-status-item">
            <span className="jr-status-item-label">Last Data Update</span>
            <span className="jr-status-item-value tabular-nums">
              {formatDateTime(provenance?.lastSyncIso)}
            </span>
          </div>
          <div className="jr-status-item">
            <span className="jr-status-item-label">Active Warnings</span>
            <span className="jr-status-item-value tabular-nums" style={{ color: 'var(--status-critical)' }}>
              {summary.activeAlertsCount} Open
            </span>
          </div>
          <div className="jr-status-item">
            <span className="jr-status-item-label">Data Coverage</span>
            <span className="jr-status-item-value tabular-nums" style={{ color: 'var(--accent-primary)' }}>
              {summary.dataCoveragePct}%
            </span>
          </div>
        </div>
      </section>

      {/* SECTION B — SIX KPI METRICS */}
      <section className="jr-kpi-grid" aria-label="Key groundwater indicators">
        <KpiCard
          label="Monitoring Stations"
          value={summary.totalStations}
          icon={Radio}
          accent="cyan"
          deltaText={`${summary.onlineCount} Live`}
          deltaDirection="good"
          description="Active Nagpur DWLR observation nodes across 13 tehsils"
        />
        <KpiCard
          label="Safe Stations"
          value={summary.safeCount}
          icon={ShieldCheck}
          accent="safe"
          deltaText={`${Math.round((summary.safeCount / summary.totalStations) * 100)}%`}
          deltaDirection="good"
          description="Water levels comfortably shallower than stress thresholds"
        />
        <KpiCard
          label="Moderate Risk"
          value={summary.moderateCount}
          icon={AlertTriangle}
          accent="moderate"
          deltaText={`${Math.round((summary.moderateCount / summary.totalStations) * 100)}%`}
          deltaDirection="neutral"
          description="Sustained seasonal drawdown approaching critical limits"
        />
        <KpiCard
          label="Critical Stations"
          value={summary.criticalCount}
          icon={AlertOctagon}
          accent="critical"
          deltaText="Breach"
          deltaDirection="bad"
          description="Exceeding critical m bgl thresholds; priority action needed"
        />
        <KpiCard
          label="Avg Water Depth"
          value={summary.avgLevelM}
          unit="m bgl"
          icon={Droplets}
          accent="teal"
          deltaText={`+${summary.avgChange30dM}m / 30d`}
          deltaDirection="bad"
          description="District mean depth below ground level (higher = deeper)"
        />
        <KpiCard
          label="Active Alerts"
          value={summary.activeAlertsCount}
          icon={BellRing}
          accent="critical"
          deltaText={`${alerts.filter((a) => a.severity === 'critical' && a.status !== 'Resolved').length} Critical`}
          deltaDirection="bad"
          description="Unresolved threshold and telemetry anomalies in queue"
        />
      </section>

      {/* SECTION C — GIS INTELLIGENCE MAP + SELECTED STATION TELEMETRY */}
      <section className="jr-grid-map-overview">
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h3 className="jr-panel-title">
                <MapPin size={15} color="var(--accent-primary)" />
                GIS Intelligence Map — Nagpur District
              </h3>
              <p className="jr-panel-subtitle">
                Interactive Leaflet spatial network; select any station marker to inspect risk & alert status
              </p>
            </div>
          </div>
          <div className="jr-panel-body">
            <NagpurIntelligenceMap
              stations={stations}
              alerts={alerts}
              selectedStationId={selectedMapStationId}
              onSelectStation={setSelectedMapStationId}
              onInspectStation={openStationDrawer}
              height={415}
              initialClustering={preferences.showClusteringByDefault}
            />
          </div>
        </div>

        {/* Selected Station Intelligence Panel */}
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h3 className="jr-panel-title">Selected Station Telemetry</h3>
              <p className="jr-panel-subtitle">Click any marker on the GIS map to switch focus</p>
            </div>
            {selectedStation && (
              <StatusBadge status={selectedStation.risk} label={getRiskLabel(selectedStation.risk)} />
            )}
          </div>

          {selectedStation && (
            <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
              <div>
                <div className="mono" style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent-primary)' }}>
                  {selectedStation.id} · {selectedStation.tehsil} Tehsil
                </div>
                <h4 style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>{selectedStation.name}</h4>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{selectedStation.location}</div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="jr-panel-elevated" style={{ padding: '10px 12px' }}>
                  <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--text-muted)' }}>Water Level</div>
                  <div className="tabular-nums" style={{ fontSize: 20, fontWeight: 700 }}>
                    {selectedStation.currentLevelM} <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>m bgl</span>
                  </div>
                </div>
                <div className="jr-panel-elevated" style={{ padding: '10px 12px' }}>
                  <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--text-muted)' }}>Historical Trend</div>
                  <div className="tabular-nums" style={{ fontSize: 15, fontWeight: 700, color: selectedStation.change30dM > 0.5 ? 'var(--status-critical)' : 'var(--status-safe)', marginTop: 3 }}>
                    {getTrendLabel(selectedStation.trend)} ({selectedStation.change30dM >= 0 ? `+${selectedStation.change30dM}` : selectedStation.change30dM}m)
                  </div>
                </div>
              </div>

              <div className="jr-panel-elevated" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Aquifer Unit</span>
                  <span>{selectedStation.aquiferType}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Critical Limit</span>
                  <span className="mono tabular-nums">{selectedStation.criticalThresholdM} m bgl</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Last Measurement</span>
                  <span className="tabular-nums">{formatDateTime(selectedStation.lastMeasurement)}</span>
                </div>
              </div>

              {selectedStationAlert ? (
                <div
                  style={{
                    background: selectedStationAlert.severity === 'critical' ? 'var(--status-critical-dim)' : 'var(--status-moderate-dim)',
                    border: `1px solid ${selectedStationAlert.severity === 'critical' ? 'var(--status-critical-border)' : 'var(--status-moderate-border)'}`,
                    borderRadius: 'var(--radius-md)',
                    padding: 11,
                    fontSize: 12,
                  }}
                >
                  <div style={{ fontWeight: 700, marginBottom: 3 }}>Active Alert: {selectedStationAlert.title}</div>
                  <div style={{ color: 'var(--text-secondary)' }}>{selectedStationAlert.recommendedResponse}</div>
                </div>
              ) : (
                <div className="jr-panel-elevated" style={{ padding: 11, fontSize: 12, color: 'var(--status-safe)' }}>
                  No active crisis alerts for this station.
                </div>
              )}

              <div style={{ marginTop: 'auto', display: 'flex', gap: 8 }}>
                <button
                  className="jr-btn primary"
                  style={{ flex: 1 }}
                  onClick={() => openStationDrawer(selectedStation.id)}
                >
                  <Eye size={14} /> Full Explainable Risk & Timeline
                </button>
                <button
                  className="jr-btn"
                  onClick={() => setTrendScope(selectedStation.id)}
                >
                  Plot Trend
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* SECTION D & E — GROUNDWATER TREND INTELLIGENCE + RISK DISTRIBUTION */}
      <section className="jr-grid-analytics">
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h3 className="jr-panel-title">
                <TrendingUp size={15} color="var(--accent-primary)" />
                Groundwater Trend Intelligence
              </h3>
              <p className="jr-panel-subtitle">
                Observed DWLR measurements (solid cyan) vs modeled forecast horizon (dashed teal) · deeper m bgl indicates depletion
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <select
                className="jr-select"
                value={trendScope}
                onChange={(e) => setTrendScope(e.target.value)}
                aria-label="Select trend scope"
              >
                <option value="REGIONAL_AVG">Nagpur District Mean</option>
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} — {s.tehsil}
                  </option>
                ))}
              </select>

              <div className="jr-filter-group">
                {[
                  { key: '7D', label: '7 DAYS' },
                  { key: '30D', label: '30 DAYS' },
                  { key: '90D', label: '90 DAYS' },
                  { key: '1Y', label: '1 YEAR' },
                ].map((tf) => (
                  <button
                    key={tf.key}
                    className={`jr-filter-pill ${horizonKey === tf.key ? 'active' : ''}`}
                    onClick={() => setHorizonKey(tf.key)}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="jr-panel-body">
            <GroundwaterTrendChart
              data={trendSeries}
              showConfidence={preferences.showForecastConfidence}
              height={295}
            />
          </div>
        </div>

        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h3 className="jr-panel-title">Regional Risk Distribution</h3>
              <p className="jr-panel-subtitle">Current classification across {summary.totalStations} stations</p>
            </div>
          </div>
          <div className="jr-panel-body">
            <RiskDistributionChart
              safeCount={summary.safeCount}
              moderateCount={summary.moderateCount}
              criticalCount={summary.criticalCount}
            />
          </div>
        </div>
      </section>

      {/* SECTION F & G — INTELLIGENCE INSIGHTS + EARLY WARNING FEED */}
      <section className="jr-grid-2">
        {/* Section F: Intelligence Insights */}
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h3 className="jr-panel-title">
                <Lightbulb size={15} color="var(--accent-primary)" />
                Intelligence Insights
              </h3>
              <p className="jr-panel-subtitle">Hydrological anomalies, decline patterns, and telemetry quality signals</p>
            </div>
          </div>
          <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {insights.map((ins) => (
              <div
                key={ins.id}
                style={{
                  background: 'rgba(7, 17, 31, 0.5)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  padding: '11px 13px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{ins.title}</span>
                  <StatusBadge status={ins.severity} label={ins.severity.toUpperCase()} />
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{ins.evidence}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                  <span className="mono">{ins.affectedStation}</span>
                  <span>{ins.timeInfo}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Section G: Early Warning Feed */}
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h3 className="jr-panel-title">
                <BellRing size={15} color="var(--status-critical)" />
                Early Warning Feed
              </h3>
              <p className="jr-panel-subtitle">Active threshold breaches and recommended emergency responses</p>
            </div>
            <span className="jr-badge critical tabular-nums">{activeAlerts.length} Active</span>
          </div>
          <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {activeAlerts.slice(0, 4).map((alert) => (
              <div
                key={alert.id}
                style={{
                  background: 'rgba(7, 17, 31, 0.5)',
                  border: '1px solid var(--border-subtle)',
                  borderLeft: `3px solid ${alert.severity === 'critical' ? 'var(--status-critical)' : 'var(--status-moderate)'}`,
                  borderRadius: 'var(--radius-md)',
                  padding: '11px 13px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <StatusBadge status={alert.severity} label={alert.severity.toUpperCase()} />
                    <span className="mono" style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--accent-primary)' }}>
                      {alert.stationId}
                    </span>
                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>{alert.stationName}</span>
                  </div>
                  <StatusBadge status={alert.status} label={alert.status} dot={false} />
                </div>

                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{alert.description}</div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <span className="tabular-nums" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Detected: {formatDateTime(alert.detectedAt)}
                  </span>
                  <button className="jr-btn sm" onClick={() => setActiveAlertModal(alert)}>
                    View Alert Details
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION H — DECISION INTELLIGENCE ENGINE */}
      <DecisionEnginePanel
        decisions={decisions}
        onInspectStation={openStationDrawer}
        limit={3}
        showViewAll
      />

      <AlertDetailModal
        alert={activeAlertModal}
        onClose={() => setActiveAlertModal(null)}
        onUpdateStatus={updateAlertStatus}
        onInspectStation={openStationDrawer}
      />
    </div>
  );
}

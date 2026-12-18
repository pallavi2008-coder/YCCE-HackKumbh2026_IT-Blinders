import { X, MapPin, Droplets, Activity, AlertTriangle, ArrowUpRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useJalrakshakData } from '../../hooks/useJalrakshakData';
import { StatusBadge } from './StatusBadge';
import { ExplainableRiskCard } from './ExplainableRiskCard';
import { CrisisTimeline } from './CrisisTimeline';
import { formatDateTime, getRiskLabel, getTrendLabel } from '../../utils/groundwaterUtils';

export function StationDetailDrawer() {
  const { inspectedStation, closeStationDrawer, alerts } = useJalrakshakData();
  const navigate = useNavigate();

  if (!inspectedStation) return null;

  const stationAlert = alerts.find((a) => a.stationId === inspectedStation.id && a.status !== 'Resolved');

  return (
    <div className="jr-drawer-backdrop" onClick={closeStationDrawer}>
      <aside className="jr-drawer" onClick={(e) => e.stopPropagation()} aria-label="Station inspection drawer">
        <div className="jr-panel-header" style={{ background: 'var(--bg-card)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="mono" style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--accent-primary)' }}>
                {inspectedStation.id}
              </span>
              <StatusBadge status={inspectedStation.risk} label={getRiskLabel(inspectedStation.risk)} />
            </div>
            <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{inspectedStation.name}</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: 'var(--text-secondary)' }}>
              <MapPin size={12} />
              <span>{inspectedStation.location} · {inspectedStation.tehsil} Tehsil</span>
            </div>
          </div>
          <button className="jr-icon-btn" onClick={closeStationDrawer} title="Close station drawer">
            <X size={16} />
          </button>
        </div>

        <div className="jr-drawer-body">
          {/* Core Measurements Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
            <div className="jr-panel-elevated" style={{ padding: '10px 12px' }}>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
                Current Depth
              </div>
              <div className="tabular-nums" style={{ fontSize: 19, fontWeight: 700, color: 'var(--text-primary)', marginTop: 2 }}>
                {inspectedStation.currentLevelM} <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>m bgl</span>
              </div>
            </div>

            <div className="jr-panel-elevated" style={{ padding: '10px 12px' }}>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
                30-Day Shift
              </div>
              <div
                className="tabular-nums"
                style={{
                  fontSize: 19,
                  fontWeight: 700,
                  color: inspectedStation.change30dM > 0.5 ? 'var(--status-critical)' : inspectedStation.change30dM < 0 ? 'var(--status-safe)' : 'var(--text-primary)',
                  marginTop: 2,
                }}
              >
                {inspectedStation.change30dM >= 0 ? `+${inspectedStation.change30dM}` : inspectedStation.change30dM}{' '}
                <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>m</span>
              </div>
            </div>

            <div className="jr-panel-elevated" style={{ padding: '10px 12px' }}>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
                Critical Limit
              </div>
              <div className="tabular-nums" style={{ fontSize: 19, fontWeight: 700, color: 'var(--text-primary)', marginTop: 2 }}>
                {inspectedStation.criticalThresholdM} <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>m bgl</span>
              </div>
            </div>
          </div>

          {/* Hydrogeology & Telemetry Metadata */}
          <div className="jr-panel-elevated" style={{ padding: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12 }}>
            <div>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 10.5, textTransform: 'uppercase' }}>Aquifer Unit</span>
              <span style={{ fontWeight: 500 }}>{inspectedStation.aquiferType}</span>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 10.5, textTransform: 'uppercase' }}>Trend Regime</span>
              <span style={{ fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Activity size={12} color="var(--accent-primary)" /> {getTrendLabel(inspectedStation.trend)}
              </span>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 10.5, textTransform: 'uppercase' }}>Last DWLR Reading</span>
              <span className="tabular-nums" style={{ fontWeight: 500 }}>{formatDateTime(inspectedStation.lastMeasurement)}</span>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 10.5, textTransform: 'uppercase' }}>Telemetry Integrity</span>
              <span className="tabular-nums" style={{ fontWeight: 500 }}>
                {inspectedStation.reliabilityPct}% ({inspectedStation.sensorStatus})
              </span>
            </div>
          </div>

          {/* Active Alert Banner if present */}
          {stationAlert && (
            <div
              style={{
                background: stationAlert.severity === 'critical' ? 'var(--status-critical-dim)' : 'var(--status-moderate-dim)',
                border: `1px solid ${stationAlert.severity === 'critical' ? 'var(--status-critical-border)' : 'var(--status-moderate-border)'}`,
                borderRadius: 'var(--radius-md)',
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700 }}>
                  <AlertTriangle size={14} /> {stationAlert.title}
                </span>
                <StatusBadge status={stationAlert.status} label={stationAlert.status} dot={false} />
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-primary)' }}>{stationAlert.description}</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                <strong>Recommended Response:</strong> {stationAlert.recommendedResponse}
              </div>
            </div>
          )}

          {/* Signature Feature C: Explainable Risk */}
          <ExplainableRiskCard station={inspectedStation} />

          {/* Signature Feature A: Crisis Timeline */}
          <CrisisTimeline station={inspectedStation} />

          {/* Quick Jump Actions */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              className="jr-btn primary"
              style={{ flex: 1 }}
              onClick={() => {
                closeStationDrawer();
                navigate(`/analytics?station=${inspectedStation.id}`);
              }}
            >
              <Droplets size={14} /> Open Forecast & Simulator <ArrowUpRight size={13} />
            </button>
            <button
              className="jr-btn"
              onClick={() => {
                closeStationDrawer();
                navigate(`/map?station=${inspectedStation.id}`);
              }}
            >
              Locate on GIS Map
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}

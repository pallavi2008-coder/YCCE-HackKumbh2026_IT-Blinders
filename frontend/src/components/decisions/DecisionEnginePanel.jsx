import { ShieldCheck, ArrowUpRight, Info } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { StatusBadge } from '../ui/StatusBadge';

export function DecisionEnginePanel({ decisions, onInspectStation, limit = 3, showViewAll = true }) {
  const navigate = useNavigate();
  const visible = limit ? decisions.slice(0, limit) : decisions;

  return (
    <section className="jr-decision-engine-panel">
      <div className="jr-panel-header" style={{ borderBottomColor: 'rgba(53, 214, 232, 0.22)' }}>
        <div className="jr-panel-title-group">
          <h3 className="jr-panel-title" style={{ color: 'var(--accent-primary)', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
            <ShieldCheck size={16} />
            Decision Intelligence Engine
          </h3>
          <p className="jr-panel-subtitle">
            Deterministic rule-based intervention priorities for Nagpur District water authorities (non-AI hydrological scoring)
          </p>
        </div>

        {showViewAll && (
          <button className="jr-btn sm primary" onClick={() => navigate('/decisions')}>
            Full Decision Matrix <ArrowUpRight size={13} />
          </button>
        )}
      </div>

      <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {visible.map((rec) => (
          <div key={rec.id} className="jr-decision-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <StatusBadge status={rec.priority} label={rec.priority} />
                <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {rec.affectedLocation}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="mono tabular-nums" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  Urgency: <strong style={{ color: 'var(--text-primary)' }}>{rec.urgency}</strong>
                </span>
                <span className="jr-badge info tabular-nums">
                  Reliability {rec.dataReliabilityPct}%
                </span>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, fontSize: 12 }}>
              <div>
                <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>
                  Detected Condition
                </div>
                <div style={{ color: 'var(--text-primary)', marginTop: 2 }}>{rec.detectedCondition}</div>
              </div>
              <div>
                <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>
                  Supporting Evidence
                </div>
                <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>{rec.evidence}</div>
              </div>
            </div>

            <div
              style={{
                background: 'rgba(53, 214, 232, 0.07)',
                border: '1px solid rgba(53, 214, 232, 0.2)',
                borderRadius: 'var(--radius-sm)',
                padding: '9px 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
                <strong style={{ color: 'var(--accent-primary)' }}>Recommended Action:</strong> {rec.recommendedAction}
              </div>
              {onInspectStation && rec.stationId && (
                <button className="jr-btn sm" onClick={() => onInspectStation(rec.stationId)}>
                  Inspect {rec.stationId}
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)' }}>
              <Info size={12} />
              <span>Explainability Basis: {rec.ruleBasis}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

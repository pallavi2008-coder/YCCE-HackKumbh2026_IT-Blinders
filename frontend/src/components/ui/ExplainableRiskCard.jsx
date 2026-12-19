import { ShieldAlert, CheckCircle2, AlertCircle } from 'lucide-react';
import { StatusBadge } from './StatusBadge';

export function ExplainableRiskCard({ station }) {
  if (!station) return null;

  return (
    <div className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--accent-primary)' }}>
          Explainable Risk Classification
        </div>
        <StatusBadge status={station.risk} label={station.risk.toUpperCase()} />
      </div>

      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
        Classification derived deterministically from observed DWLR depth ({station.currentLevelM} m bgl),
        30-day trend (+{station.change30dM} m), and station threshold rules.
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {(station.explainability || []).map((item, idx) => {
          const Icon =
            item.severity === 'critical'
              ? ShieldAlert
              : item.severity === 'moderate'
                ? AlertCircle
                : CheckCircle2;
          const color =
            item.severity === 'critical'
              ? 'var(--status-critical)'
              : item.severity === 'moderate'
                ? 'var(--status-moderate)'
                : 'var(--status-safe)';

          return (
            <div
              key={idx}
              style={{
                background: 'rgba(7, 17, 31, 0.55)',
                border: '1px solid var(--border-subtle)',
                borderLeft: `3px solid ${color}`,
                borderRadius: 'var(--radius-sm)',
                padding: '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
                  <Icon size={13} color={color} />
                  {item.factor}
                </span>
                <span className="mono tabular-nums" style={{ fontSize: 11, fontWeight: 600, color }}>
                  {item.metric}
                </span>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {item.detail}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

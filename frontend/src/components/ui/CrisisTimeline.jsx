import { Clock } from 'lucide-react';
import { StatusBadge } from './StatusBadge';

export function CrisisTimeline({ station }) {
  if (!station || !station.crisisTimeline) return null;

  const colorMap = {
    safe: 'var(--status-safe)',
    info: 'var(--accent-primary)',
    moderate: 'var(--status-moderate)',
    critical: 'var(--status-critical)',
  };

  return (
    <div className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-primary)' }}>
          <Clock size={13} color="var(--accent-primary)" />
          Groundwater Crisis Timeline
        </div>
        <StatusBadge status="demo" label="Illustrative Demo Timeline" dot={false} />
      </div>

      <div className="jr-timeline">
        {station.crisisTimeline.map((step, index) => {
          const isLast = index === station.crisisTimeline.length - 1;
          const nodeColor = colorMap[step.status] || 'var(--accent-primary)';
          return (
            <div key={step.stage} className="jr-timeline-step">
              <div className="jr-timeline-rail">
                <span className="jr-timeline-node" style={{ background: nodeColor }} />
                {!isLast && <span className="jr-timeline-line" />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: nodeColor }}>{step.stage}</span>
                  <span className="mono tabular-nums" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {step.date} · {step.levelM} m bgl
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>{step.note}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

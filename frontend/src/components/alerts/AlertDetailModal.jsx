import { X, AlertTriangle, CheckCircle2, Send } from 'lucide-react';
import { StatusBadge } from '../ui/StatusBadge';
import { formatDateTime } from '../../utils/groundwaterUtils';

export function AlertDetailModal({ alert, onClose, onUpdateStatus, onInspectStation }) {
  if (!alert) return null;

  return (
    <div className="jr-modal-backdrop" onClick={onClose}>
      <div className="jr-modal" onClick={(e) => e.stopPropagation()}>
        <div className="jr-panel-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle
              size={16}
              color={alert.severity === 'critical' ? 'var(--status-critical)' : 'var(--status-moderate)'}
            />
            <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-primary)' }}>
              {alert.id}
            </span>
            <StatusBadge status={alert.severity} label={alert.severity.toUpperCase()} />
            <StatusBadge status={alert.status} label={alert.status} dot={false} />
          </div>
          <button className="jr-icon-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 700 }}>{alert.title}</h3>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
              {alert.stationId} · {alert.stationName} ({alert.location})
            </div>
          </div>

          <div className="jr-panel-elevated" style={{ padding: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12 }}>
            <div>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 10.5, textTransform: 'uppercase' }}>Detected At</span>
              <span className="tabular-nums">{formatDateTime(alert.detectedAt)}</span>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 10.5, textTransform: 'uppercase' }}>Current Workflow Status</span>
              <span>{alert.status}</span>
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Alert Description</div>
            <div style={{ fontSize: 13, color: 'var(--text-primary)', marginTop: 3 }}>{alert.description}</div>
          </div>

          <div>
            <div style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Measured Evidence</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>{alert.evidence}</div>
          </div>

          <div
            style={{
              background: 'rgba(53, 214, 232, 0.08)',
              border: '1px solid var(--accent-primary-border)',
              borderRadius: 'var(--radius-md)',
              padding: 12,
            }}
          >
            <div style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--accent-primary)', fontWeight: 700 }}>
              Recommended Authority Response
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-primary)', marginTop: 4 }}>{alert.recommendedResponse}</div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', paddingTop: 6 }}>
            <button
              className="jr-btn"
              onClick={() => {
                onClose();
                onInspectStation(alert.stationId);
              }}
            >
              Inspect Station Telemetry
            </button>

            <div style={{ display: 'flex', gap: 8 }}>
              {alert.status === 'Active' && (
                <button
                  className="jr-btn"
                  onClick={() => {
                    onUpdateStatus(alert.id, 'Acknowledged');
                    onClose();
                  }}
                >
                  <Send size={13} /> Acknowledge
                </button>
              )}
              {alert.status !== 'Resolved' && (
                <button
                  className="jr-btn primary"
                  onClick={() => {
                    onUpdateStatus(alert.id, 'Resolved');
                    onClose();
                  }}
                >
                  <CheckCircle2 size={13} /> Mark Resolved
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

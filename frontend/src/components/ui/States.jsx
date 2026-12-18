import { AlertTriangle, Database, RefreshCw } from 'lucide-react';

export function LoadingState({ message = 'Synchronizing Nagpur DWLR telemetry...' }) {
  return (
    <div className="jr-panel" style={{ padding: '44px 20px', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
      <RefreshCw size={22} color="var(--accent-primary)" style={{ animation: 'spin 1.1s linear infinite' }} />
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{message}</div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Checking backend health and loading spatial station adapters</div>
      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

export function ErrorState({ message = 'Unable to load telemetry.', onRetry }) {
  return (
    <div className="jr-panel" style={{ padding: '36px 20px', alignItems: 'center', justifyContent: 'center', gap: 10, borderColor: 'var(--status-critical-border)' }}>
      <AlertTriangle size={22} color="var(--status-critical)" />
      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>Telemetry Error</div>
      <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', textAlign: 'center', maxWidth: 440 }}>{message}</div>
      {onRetry && (
        <button className="jr-btn primary sm" onClick={onRetry} style={{ marginTop: 6 }}>
          <RefreshCw size={13} /> Retry Sync
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title = 'No matching records', description = 'Adjust your search or risk filters to inspect monitoring stations.' }) {
  return (
    <div style={{ padding: '36px 18px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, textAlign: 'center' }}>
      <Database size={20} color="var(--text-muted)" />
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{title}</div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', maxWidth: 380 }}>{description}</div>
    </div>
  );
}

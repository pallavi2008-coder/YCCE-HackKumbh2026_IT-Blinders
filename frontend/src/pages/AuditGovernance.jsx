import { useState, useEffect } from 'react';
import { ShieldCheck, History } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { fetchAuditLogs } from '../services/governanceService';
import { LoadingState, EmptyState } from '../components/ui/States';
import { formatDateTime } from '../utils/groundwaterUtils';

export function AuditGovernance() {
  const { session } = useJalrakshakData();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!session?.access_token) return;
    let mounted = true;
    fetchAuditLogs(session.access_token, 80)
      .then((res) => {
        if (mounted) setData(res);
      })
      .catch((err) => {
        if (mounted) setError(err?.response?.data?.message || err.message || 'Failed to load audit logs.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [session]);

  if (loading) return <LoadingState message="Loading governance audit trail..." />;
  if (error) {
    return (
      <div className="jr-panel" style={{ padding: 20, color: 'var(--status-critical)' }}>
        {error}
      </div>
    );
  }

  const systemLogs = data?.systemLogs || [];
  const actionLogs = data?.actionLogs || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h1 style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} color="var(--accent-primary)" />
              System Security & Governance Audit Trail
            </h1>
            <p className="jr-panel-subtitle">
              Traceable record of authentication events, RBAC enforcement, data syncs, and policy actions
            </p>
          </div>
        </div>
        <div className="jr-panel-body" style={{ overflowX: 'auto' }}>
          {!data?.systemAuditTableReady ? (
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Run <code>backend/supabase/foundation_migration.sql</code> in Supabase SQL Editor to enable persistent <code>public.audit_logs</code>. Intervention action logs are displayed below.
            </div>
          ) : systemLogs.length === 0 ? (
            <EmptyState title="No system audit events yet" description="API governance actions will be logged automatically." />
          ) : (
            <table className="jr-table">
              <thead>
                <tr>
                  <th>Timestamp (UTC)</th>
                  <th>Actor</th>
                  <th>Role</th>
                  <th>Action</th>
                  <th>Resource</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {systemLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="mono">{formatDateTime(log.created_at)}</td>
                    <td>{log.actor_email || 'system'}</td>
                    <td><span className="jr-badge info">{log.actor_role}</span></td>
                    <td className="mono">{log.action}</td>
                    <td className="mono">{log.resource_type}{log.resource_id ? `:${log.resource_id}` : ''}</td>
                    <td className="mono">{log.status_code}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h2 style={{ fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <History size={15} color="var(--accent-primary)" />
              Intervention Workflow Audit Logs ({actionLogs.length})
            </h2>
          </div>
        </div>
        <div className="jr-panel-body" style={{ overflowX: 'auto' }}>
          {actionLogs.length === 0 ? (
            <EmptyState title="No intervention logs recorded" description="Action state transitions will appear here." />
          ) : (
            <table className="jr-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Decision ID</th>
                  <th>Actor</th>
                  <th>Role</th>
                  <th>Transition</th>
                  <th>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {actionLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="mono">{formatDateTime(log.created_at)}</td>
                    <td className="mono">{log.decision_id}</td>
                    <td>{log.actor_name}</td>
                    <td><span className="jr-badge info">{log.actor_role}</span></td>
                    <td className="mono">{log.from_status || 'NEW'} → {log.to_status}</td>
                    <td>{log.remarks || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

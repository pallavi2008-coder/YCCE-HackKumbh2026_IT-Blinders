import { useState, useMemo } from 'react';
import { BellRing, CheckCircle2, Send, Eye, AlertTriangle } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { StatusBadge } from '../components/ui/StatusBadge';
import { KpiCard } from '../components/ui/KpiCard';
import { AlertDetailModal } from '../components/alerts/AlertDetailModal';
import { LoadingState, ErrorState, EmptyState } from '../components/ui/States';
import { formatDateTime } from '../utils/groundwaterUtils';

export function CrisisAlerts() {
  const { loading, error, refreshData, alerts, updateAlertStatus, openStationDrawer } = useJalrakshakData();
  const [severityFilter, setSeverityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedAlert, setSelectedAlert] = useState(null);

  const counts = useMemo(() => {
    const critical = alerts.filter((a) => a.severity === 'critical' && a.status !== 'Resolved').length;
    const moderate = alerts.filter((a) => a.severity === 'moderate' && a.status !== 'Resolved').length;
    const resolved = alerts.filter((a) => a.status === 'Resolved').length;
    return { critical, moderate, resolved, total: alerts.length };
  }, [alerts]);

  const filteredAlerts = useMemo(() => {
    return alerts.filter((a) => {
      const matchSeverity = severityFilter === 'all' || a.severity === severityFilter;
      const matchStatus = statusFilter === 'all' || a.status.toLowerCase() === statusFilter;
      return matchSeverity && matchStatus;
    });
  }, [alerts, severityFilter, statusFilter]);

  if (loading && alerts.length === 0) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={refreshData} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 14 }}>
        <KpiCard
          label="Open Critical Alerts"
          value={counts.critical}
          icon={AlertTriangle}
          accent="critical"
          description="Immediate threshold violations requiring field deployment"
        />
        <KpiCard
          label="Open Moderate Alerts"
          value={counts.moderate}
          icon={BellRing}
          accent="moderate"
          description="Approaching critical thresholds or telemetry quality lag"
        />
        <KpiCard
          label="Resolved Alerts"
          value={counts.resolved}
          icon={CheckCircle2}
          accent="safe"
          description="Completed interventions and verified recharge recovery"
        />
      </div>

      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h1 style={{ fontSize: 16, fontWeight: 700 }}>Crisis & Early Warning Center</h1>
            <p className="jr-panel-subtitle">
              Track active threshold violations, acknowledge incidents, and coordinate Nagpur GSDA field responses
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div className="jr-filter-group">
              {['all', 'critical', 'moderate'].map((sev) => (
                <button
                  key={sev}
                  className={`jr-filter-pill ${severityFilter === sev ? 'active' : ''}`}
                  onClick={() => setSeverityFilter(sev)}
                >
                  {sev.toUpperCase()}
                </button>
              ))}
            </div>

            <div className="jr-filter-group">
              {['all', 'active', 'acknowledged', 'resolved'].map((st) => (
                <button
                  key={st}
                  className={`jr-filter-pill ${statusFilter === st ? 'active' : ''}`}
                  onClick={() => setStatusFilter(st)}
                >
                  {st.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {filteredAlerts.length === 0 ? (
            <EmptyState title="No alerts match current filters" description="Change severity or status filters to view alert history." />
          ) : (
            filteredAlerts.map((alert) => (
              <div
                key={alert.id}
                className="jr-panel-elevated"
                style={{
                  padding: 14,
                  borderLeft: `3px solid ${
                    alert.status === 'Resolved'
                      ? 'var(--status-safe)'
                      : alert.severity === 'critical'
                        ? 'var(--status-critical)'
                        : 'var(--status-moderate)'
                  }`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="mono" style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent-primary)' }}>
                      {alert.id}
                    </span>
                    <StatusBadge status={alert.severity} label={alert.severity.toUpperCase()} />
                    <StatusBadge status={alert.status} label={alert.status} dot={false} />
                    <span style={{ fontSize: 13.5, fontWeight: 700 }}>{alert.title}</span>
                  </div>

                  <span className="tabular-nums" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    Detected: {formatDateTime(alert.detectedAt)}
                  </span>
                </div>

                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  <strong style={{ color: 'var(--text-primary)' }}>{alert.stationId} · {alert.stationName}</strong> ({alert.location}) — {alert.description}
                </div>

                <div style={{ fontSize: 12, color: 'var(--text-secondary)', background: 'rgba(7,17,31,0.5)', padding: '8px 10px', borderRadius: 4 }}>
                  <strong style={{ color: 'var(--accent-primary)' }}>Recommended Response:</strong> {alert.recommendedResponse}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Evidence: {alert.evidence}</span>

                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="jr-btn sm" onClick={() => openStationDrawer(alert.stationId)}>
                      <Eye size={12} /> Station
                    </button>
                    <button className="jr-btn sm" onClick={() => setSelectedAlert(alert)}>
                      Details
                    </button>
                    {alert.status === 'Active' && (
                      <button
                        className="jr-btn sm"
                        onClick={() => updateAlertStatus(alert.id, 'Acknowledged')}
                      >
                        <Send size={12} /> Acknowledge
                      </button>
                    )}
                    {alert.status !== 'Resolved' && (
                      <button
                        className="jr-btn sm primary"
                        onClick={() => updateAlertStatus(alert.id, 'Resolved')}
                      >
                        <CheckCircle2 size={12} /> Resolve
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <AlertDetailModal
        alert={selectedAlert}
        onClose={() => setSelectedAlert(null)}
        onUpdateStatus={updateAlertStatus}
        onInspectStation={openStationDrawer}
      />
    </div>
  );
}

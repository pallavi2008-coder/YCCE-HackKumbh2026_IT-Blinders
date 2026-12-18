import { useState, useMemo, useEffect } from 'react';
import { BellRing, CheckCircle2, Send, Eye, AlertTriangle, ShieldAlert, Languages } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { fetchEarlyWarnings } from '../services/intelligenceService';
import { SUPPORTED_LANGUAGES, getAlertStrings } from '../utils/i18nAlerts';
import { StatusBadge } from '../components/ui/StatusBadge';
import { KpiCard } from '../components/ui/KpiCard';
import { AlertDetailModal } from '../components/alerts/AlertDetailModal';
import { LoadingState, ErrorState, EmptyState } from '../components/ui/States';
import { formatDateTime } from '../utils/groundwaterUtils';

export function CrisisAlerts() {
  const { loading, error, refreshData, alerts, updateAlertStatus, openStationDrawer, session } =
    useJalrakshakData();
  const [severityFilter, setSeverityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedAlert, setSelectedAlert] = useState(null);
  const [earlyWarningsData, setEarlyWarningsData] = useState(null);
  const [lang, setLang] = useState('en');
  const t = getAlertStrings(lang);

  useEffect(() => {
    if (!session?.access_token) return undefined;
    let active = true;
    fetchEarlyWarnings(30, session.access_token)
      .then((res) => {
        if (active) setEarlyWarningsData(res);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [session]);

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
            <h1 style={{ fontSize: 16, fontWeight: 700 }}>{t.pageTitle}</h1>
            <p className="jr-panel-subtitle">{t.pageSubtitle}</p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div className="jr-filter-group" title="Alert Language (English / Hindi / Marathi)">
              <span style={{ padding: '4px 6px', display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)' }}>
                <Languages size={13} />
              </span>
              {SUPPORTED_LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  className={`jr-filter-pill ${lang === l.code ? 'active' : ''}`}
                  onClick={() => setLang(l.code)}
                >
                  {l.label}
                </button>
              ))}
            </div>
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

      {/* Master Prompt 03: Predictive Early-Warning Intelligence (Sensor QC vs Aquifer Depletion) */}
      {earlyWarningsData && (
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h2 style={{ fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldAlert size={15} color="var(--accent-primary)" />
                {t.earlyWarningTitle}
              </h2>
              <p className="jr-panel-subtitle">
                Separates Sensor Quality faults from Aquifer Depletion warnings across {earlyWarningsData.evaluatedStations} evaluated Nagpur stations
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11.5 }}>
              <span className="jr-badge critical">
                Aquifer Depletion: {earlyWarningsData.counts?.aquiferDepletionWarnings ?? 0}
              </span>
              <span className="jr-badge moderate">
                Sensor Quality: {earlyWarningsData.counts?.sensorQualityWarnings ?? 0}
              </span>
              <span className="jr-badge info">
                Convention Unconfirmed: {earlyWarningsData.counts?.conventionUnconfirmedWarnings ?? 0}
              </span>
            </div>
          </div>
          <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[
              ...(earlyWarningsData.aquiferDepletionWarnings || []),
              ...(earlyWarningsData.sensorQualityWarnings || []),
              ...(earlyWarningsData.conventionUnconfirmedWarnings || []).slice(0, 4),
            ].length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                No predictive early warnings triggered across evaluated stations.
              </div>
            ) : (
              [
                ...(earlyWarningsData.aquiferDepletionWarnings || []),
                ...(earlyWarningsData.sensorQualityWarnings || []),
                ...(earlyWarningsData.conventionUnconfirmedWarnings || []).slice(0, 4),
              ].map((w) => (
                <div key={`${w.stationId}-${w.alertCategory}`} className="jr-panel-elevated" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>{w.stationId}</span>
                      <strong style={{ fontSize: 13 }}>{w.stationName}</strong>
                      <span className="jr-badge info">{w.alertCategory}</span>
                    </div>
                    <StatusBadge
                      status={w.riskLevel === 'CRITICAL' || w.riskLevel === 'HIGH' ? 'critical' : w.riskLevel === 'SENSOR_QUALITY_ISSUE' ? 'moderate' : 'demo'}
                      label={w.riskLevel}
                    />
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    <strong>Factors:</strong> {(w.contributingFactors || []).join(' · ')}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-primary)' }}>
                    <strong>{t.recommendedAction}:</strong>{' '}
                    {lang === 'en' ? w.recommendedAction : t.guidanceByRisk[w.riskLevel] || w.recommendedAction}
                  </div>
                  {lang !== 'en' && (
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      <strong>{t.originalEnglishLabel}:</strong> {w.recommendedAction}
                    </div>
                  )}
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    {t.officerInstruction}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Confidence: {w.confidence} · Deduplication: {w.warningAction?.action} · Convention: {w.measurementConvention}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <AlertDetailModal
        alert={selectedAlert}
        onClose={() => setSelectedAlert(null)}
        onUpdateStatus={updateAlertStatus}
        onInspectStation={openStationDrawer}
      />
    </div>
  );
}

import { useState, useMemo } from 'react';
import { ShieldCheck, CheckCircle2, PlayCircle, Eye } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState, ErrorState } from '../components/ui/States';

export function DecisionSupport() {
  const { loading, error, refreshData, decisions, updateDecisionStatus, openStationDrawer } = useJalrakshakData();
  const [statusFilter, setStatusFilter] = useState('all');

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return decisions;
    return decisions.filter((d) => d.status.toLowerCase() === statusFilter);
  }, [decisions, statusFilter]);

  if (loading && decisions.length === 0) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={refreshData} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="jr-decision-engine-panel">
        <div className="jr-panel-header" style={{ borderBottomColor: 'rgba(53, 214, 232, 0.22)' }}>
          <div className="jr-panel-title-group">
            <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={17} />
              Decision Support & Intervention Matrix
            </h1>
            <p className="jr-panel-subtitle">
              Explainable, rule-backed action queue prioritized by threshold severity, drawdown velocity, and population exposure
            </p>
          </div>

          <div className="jr-filter-group">
            {['all', 'pending review', 'approved', 'in execution', 'completed'].map((st) => (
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

        <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {filtered.map((rec) => (
            <div key={rec.id} className="jr-decision-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent-primary)', fontWeight: 700 }}>
                    {rec.id}
                  </span>
                  <StatusBadge status={rec.priority} label={rec.priority} />
                  <StatusBadge status={rec.status} label={rec.status} dot={false} />
                  <span style={{ fontSize: 14, fontWeight: 700 }}>{rec.affectedLocation}</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="mono tabular-nums" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    Urgency Score: <strong style={{ color: 'var(--text-primary)' }}>{rec.urgencyScore}/100</strong>
                  </span>
                  <span className="jr-badge info tabular-nums">Reliability {rec.dataReliabilityPct}%</span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, fontSize: 12.5 }}>
                <div>
                  <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Detected Condition</div>
                  <div style={{ marginTop: 3 }}>{rec.detectedCondition}</div>
                </div>
                <div>
                  <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Supporting Evidence</div>
                  <div style={{ marginTop: 3, color: 'var(--text-secondary)' }}>{rec.evidence}</div>
                </div>
                <div>
                  <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Expected Outcome</div>
                  <div style={{ marginTop: 3, color: 'var(--status-safe)' }}>{rec.expectedOutcome}</div>
                </div>
              </div>

              <div
                style={{
                  background: 'rgba(53, 214, 232, 0.08)',
                  border: '1px solid rgba(53, 214, 232, 0.22)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '10px 12px',
                  fontSize: 12.5,
                }}
              >
                <strong style={{ color: 'var(--accent-primary)' }}>Recommended Intervention ({rec.urgency}):</strong> {rec.recommendedAction}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Rule Basis: {rec.ruleBasis}</span>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {rec.stationId && (
                    <button className="jr-btn sm" onClick={() => openStationDrawer(rec.stationId)}>
                      <Eye size={12} /> Inspect {rec.stationId}
                    </button>
                  )}
                  {rec.status === 'Pending Review' && (
                    <button className="jr-btn sm" onClick={() => updateDecisionStatus(rec.id, 'Approved')}>
                      Approve Action
                    </button>
                  )}
                  {(rec.status === 'Pending Review' || rec.status === 'Approved') && (
                    <button className="jr-btn sm" onClick={() => updateDecisionStatus(rec.id, 'In Execution')}>
                      <PlayCircle size={12} /> Start Execution
                    </button>
                  )}
                  {rec.status !== 'Completed' && (
                    <button className="jr-btn sm primary" onClick={() => updateDecisionStatus(rec.id, 'Completed')}>
                      <CheckCircle2 size={12} /> Mark Completed
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

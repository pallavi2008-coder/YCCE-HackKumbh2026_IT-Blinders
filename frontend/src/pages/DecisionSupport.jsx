import { useState, useMemo } from 'react';
import { ShieldCheck, CheckCircle2, PlayCircle, Eye } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState, ErrorState } from '../components/ui/States';

export function DecisionSupport() {
  const { loading, error, refreshData, decisions, updateDecisionStatus, openStationDrawer } = useJalrakshakData();
  const [statusFilter, setStatusFilter] = useState('all');
  const [assignedOfficers, setAssignedOfficers] = useState({});
  const [sessionNotice, setSessionNotice] = useState(false);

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
              Action Management & Officer Assignment
            </h1>
            <p className="jr-panel-subtitle">
              Review recommended interventions, assign responsible officers, and track completion status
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
          {sessionNotice && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--status-moderate-dim)',
                border: '1px solid var(--status-moderate-border)',
                fontSize: 12,
                color: 'var(--text-primary)',
              }}
            >
              <strong>Session-only update:</strong> Status and officer assignments are stored in local
              browser memory for this session (authenticated database write requires sign-in).
            </div>
          )}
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
                  background: 'var(--accent-primary-dim)',
                  border: '1px solid var(--accent-primary-border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '10px 12px',
                  fontSize: 12.5,
                }}
              >
                <strong style={{ color: 'var(--accent-primary)' }}>Recommended Intervention ({rec.urgency}):</strong> {rec.recommendedAction}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Rule Basis: {rec.ruleBasis}</span>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    Officer:
                    <select
                      className="jr-select"
                      style={{ padding: '4px 8px', fontSize: 11.5 }}
                      value={assignedOfficers[rec.id] || ''}
                      onChange={(e) => {
                        setAssignedOfficers((prev) => ({ ...prev, [rec.id]: e.target.value }));
                        setSessionNotice(true);
                      }}
                    >
                      <option value="">Unassigned</option>
                      <option value="District Hydrogeologist">District Hydrogeologist</option>
                      <option value="GSDA Field Officer">GSDA Field Officer</option>
                      <option value="MPCB Inspector">MPCB Inspector</option>
                      <option value="Tehsil Water Officer">Tehsil Water Officer</option>
                    </select>
                  </label>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {rec.stationId && (
                    <button className="jr-btn sm" onClick={() => openStationDrawer(rec.stationId)}>
                      <Eye size={12} /> Inspect {rec.stationId}
                    </button>
                  )}
                  {rec.status === 'Pending Review' && (
                    <button
                      className="jr-btn sm"
                      onClick={() => {
                        updateDecisionStatus(rec.id, 'Approved');
                        setSessionNotice(true);
                      }}
                    >
                      Approve Action
                    </button>
                  )}
                  {(rec.status === 'Pending Review' || rec.status === 'Approved') && (
                    <button
                      className="jr-btn sm"
                      onClick={() => {
                        updateDecisionStatus(rec.id, 'In Execution');
                        setSessionNotice(true);
                      }}
                    >
                      <PlayCircle size={12} /> Start Execution
                    </button>
                  )}
                  {rec.status !== 'Completed' && (
                    <button
                      className="jr-btn sm primary"
                      onClick={() => {
                        updateDecisionStatus(rec.id, 'Completed');
                        setSessionNotice(true);
                      }}
                    >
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

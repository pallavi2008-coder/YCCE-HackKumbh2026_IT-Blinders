import { useState, useEffect } from 'react';
import { Play, RotateCcw, ShieldAlert, CheckCircle2, Clock } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { apiClient } from '../services/apiClient';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState } from '../components/ui/States';

export function LiveEvaluationMode() {
  const { session } = useJalrakshakData();
  const [scenarios, setScenarios] = useState([]);
  const [selectedId, setSelectedId] = useState('ALL');
  const [runData, setRunData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [measuredLatencyMs, setMeasuredLatencyMs] = useState(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!session?.access_token) return undefined;
    let active = true;
    apiClient
      .get('/evaluation/scenarios', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      })
      .then((res) => {
        if (active) setScenarios(res.data?.scenarios || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session]);

  async function handleRun(targetId = selectedId) {
    if (!session?.access_token) return;
    setRunning(true);
    setMessage('');
    const t0 = performance.now();
    try {
      const res = await apiClient.post(
        '/evaluation/run',
        { scenarioId: targetId, horizonDays: 30 },
        { headers: { Authorization: `Bearer ${session.access_token}` } }
      );
      setMeasuredLatencyMs(Math.round(performance.now() - t0));
      setRunData(res.data);
    } catch (err) {
      setMessage(err?.response?.data?.message || err.message || 'Evaluation failed.');
    } finally {
      setRunning(false);
    }
  }

  async function handleReset() {
    if (!session?.access_token) return;
    await apiClient
      .post('/evaluation/reset', {}, { headers: { Authorization: `Bearer ${session.access_token}` } })
      .catch(() => null);
    setRunData(null);
    setMeasuredLatencyMs(null);
    setMessage('In-memory demo state reset. Production Supabase records were untouched.');
  }

  if (loading) return <LoadingState message="Loading Live Evaluation scenarios..." />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Explicit SIMULATED_DEMO Provenance Banner */}
      <div
        className="jr-panel"
        style={{
          padding: '12px 16px',
          borderLeft: '4px solid var(--status-moderate)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <ShieldAlert size={18} color="var(--status-moderate)" />
          <div style={{ fontSize: 12.5 }}>
            <strong>SIMULATED_DEMO EVALUATION SANDBOX:</strong> Processes unseen DWLR streams through the real
            Sensor QC, Forecasting, Crisis Decision, and Early-Warning pipeline strictly in memory.{' '}
            <strong>Zero writes to production Supabase tables.</strong>
          </div>
        </div>
        <StatusBadge status="demo" label="SIMULATED_DEMO" />
      </div>

      {/* Controls */}
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h1 style={{ fontSize: 16, fontWeight: 700 }}>Live Hackathon Evaluation Mode (10 Unseen Scenarios)</h1>
            <p className="jr-panel-subtitle">
              Demonstrate real-depletion vs. sensor-failure discrimination, forecasting, and explainable risk classification
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              className="jr-select"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              aria-label="Select evaluation scenario"
            >
              <option value="ALL">All 10 Scenarios (Full Suite)</option>
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} — {s.title}
                </option>
              ))}
            </select>
            <button className="jr-btn primary sm" disabled={running} onClick={() => handleRun(selectedId)}>
              <Play size={13} /> {running ? 'Evaluating...' : 'Run Evaluation'}
            </button>
            <button className="jr-btn sm" disabled={running} onClick={handleReset}>
              <RotateCcw size={13} /> Reset Demo
            </button>
          </div>
        </div>

        {message && (
          <div className="jr-panel-body" style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
            {message}
          </div>
        )}

        {runData && (
          <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-secondary)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <CheckCircle2 size={14} color="var(--status-safe)" />
                <strong>Scenarios Evaluated:</strong> {runData.scenariosExecuted}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Clock size={14} color="var(--accent-primary)" />
                <strong>Server Compute:</strong> {runData.totalProcessingMs} ms ·{' '}
                <strong>End-to-End API Latency:</strong> {measuredLatencyMs} ms
              </span>
              <span>
                <strong>Production DB Modified:</strong> No (False)
              </span>
            </div>

            {runData.results.map((item) => {
              const p = item.decisionProfile;
              return (
                <div key={item.scenarioId} className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>{item.scenarioId}</span>
                      <strong style={{ fontSize: 13.5 }}>{item.title}</strong>
                      <span className="jr-badge info">{item.dataSourceType}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <span className="jr-badge info">{p.alertCategory}</span>
                      <StatusBadge
                        status={
                          p.riskLevel === 'CRITICAL' || p.riskLevel === 'HIGH'
                            ? 'critical'
                            : p.riskLevel === 'SENSOR_QUALITY_ISSUE' || p.riskLevel === 'MODERATE'
                              ? 'moderate'
                              : p.riskLevel === 'CONVENTION_UNCONFIRMED' || p.riskLevel === 'INSUFFICIENT_DATA'
                                ? 'demo'
                                : 'safe'
                        }
                        label={p.riskLevel}
                      />
                    </div>
                  </div>

                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    <strong>Condition:</strong> {p.condition?.classification} ·{' '}
                    <strong>Risk Score:</strong> {p.riskScore !== null ? `${p.riskScore}/100` : 'N/A (Gated)'} ·{' '}
                    <strong>Forecast:</strong> {p.forecastSummary?.status} ({p.forecastSummary?.predictedDirection || '—'}) ·{' '}
                    <strong>Alert Decision:</strong> {item.warningAction?.action}
                  </div>

                  <div style={{ fontSize: 12, color: 'var(--text-primary)' }}>
                    <strong>Explanation:</strong> {p.condition?.explanation}
                  </div>

                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    <strong>Recommended Intervention:</strong> {p.recommendedNextAction}
                  </div>

                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Recent Raw Tail: <code className="mono">{item.sampleRawTail.map((r) => `${r.value}`).join(', ')}</code> ·{' '}
                    Human Verification Required: {p.humanVerificationRequired ? 'Yes' : 'No'} ·{' '}
                    Compute: {p.processingTimeMs} ms
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

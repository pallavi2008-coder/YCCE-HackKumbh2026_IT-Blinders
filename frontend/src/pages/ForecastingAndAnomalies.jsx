import { useCallback, useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { Cpu, Activity, AlertTriangle, TrendingUp } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import {
  fetchMlEngineStatus,
  fetchStationMlForecast,
} from '../services/intelligenceService';
import { GroundwaterForecasting } from './GroundwaterForecasting';
import { LoadingState, ErrorState } from '../components/ui/States';

export function ForecastingAndAnomalies() {
  const { accessToken, stations } = useJalrakshakData();
  const [activeTab, setActiveTab] = useState('ml');
  const [mlStatus, setMlStatus] = useState(null);
  const [selectedStationId, setSelectedStationId] = useState('');
  const effectiveStationId = selectedStationId || stations[0]?.id || '';
  const [horizonDays, setHorizonDays] = useState(30);
  const [mlData, setMlData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    fetchMlEngineStatus(accessToken)
      .then((res) => {
        if (active) setMlStatus(res);
      })
      .catch(() => {
        if (active) setMlStatus({ available: false });
      });
    return () => {
      active = false;
    };
  }, [accessToken]);

  const loadStationMl = useCallback(async () => {
    if (!accessToken || !effectiveStationId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchStationMlForecast(effectiveStationId, horizonDays, accessToken);
      setMlData(res);
    } catch (err) {
      setError(err?.response?.data?.message || err.message || 'Failed to execute ML forecasting.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, effectiveStationId, horizonDays]);

  useEffect(() => {
    if (activeTab !== 'ml' || !accessToken || !effectiveStationId) return;
    let cancelled = false;
    Promise.resolve()
      .then(() => {
        if (!cancelled) {
          setLoading(true);
          setError(null);
        }
        return fetchStationMlForecast(effectiveStationId, horizonDays, accessToken);
      })
      .then((res) => {
        if (!cancelled) setMlData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.response?.data?.message || err.message || 'Failed to execute ML forecasting.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, accessToken, effectiveStationId, horizonDays]);

  const mlForecast = mlData?.mlForecast;
  const forecastChartData = (mlForecast?.forecastPoints || []).map((pt) => ({
    date: pt.date,
    predicted: pt.predictedLevelM,
    lower: pt.predictionInterval90?.lowerM,
    upper: pt.predictionInterval90?.upperM,
  }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        className="jr-panel"
        style={{
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>Module 3 — Multi-Horizon Forecasting & Anomaly Engine</h2>
          <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
            Genuine Python ML (XGBoost, Random Forest, LSTM, Hybrid Sequence) + Statistical Baselines & IsolationForest Anomaly Detection
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={`jr-btn ${activeTab === 'ml' ? 'primary' : ''}`}
            onClick={() => setActiveTab('ml')}
          >
            <Cpu size={15} /> Python ML & Anomalies
          </button>
          <button
            type="button"
            className={`jr-btn ${activeTab === 'district' ? 'primary' : ''}`}
            onClick={() => setActiveTab('district')}
          >
            <TrendingUp size={15} /> District Backtest Overview
          </button>
        </div>
      </div>

      {activeTab === 'district' ? (
        <GroundwaterForecasting />
      ) : (
        <>
          <div className="jr-panel" style={{ padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                className="jr-select"
                style={{ minWidth: 260 }}
                value={effectiveStationId}
                onChange={(e) => setSelectedStationId(e.target.value)}
              >
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} — {s.name} ({s.tehsil || 'Nagpur'})
                  </option>
                ))}
              </select>
              {[7, 30, 180].map((h) => (
                <button
                  key={h}
                  type="button"
                  className={`jr-btn ${horizonDays === h ? 'primary' : ''}`}
                  onClick={() => setHorizonDays(h)}
                >
                  {h === 7 ? '7-Day' : h === 30 ? '1-Month (30d)' : '6-Month (180d)'}
                </button>
              ))}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Python ML Runtime:{' '}
              <strong style={{ color: mlStatus?.available ? '#16a34a' : '#d97706' }}>
                {mlStatus?.available ? `ONLINE (${mlStatus.modelVersion || 'v4.0'})` : 'Checking / Statistical Fallback'}
              </strong>
            </div>
          </div>

          {loading ? (
            <LoadingState message={`Training & backtesting XGBoost, Random Forest, LSTM & Hybrid models (${horizonDays}d)...`} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadStationMl} />
          ) : mlData ? (
            <>
              {mlForecast?.status === 'INSUFFICIENT_HISTORY' ? (
                <div className="jr-panel" style={{ padding: 18, borderLeft: '4px solid #d97706' }}>
                  <h3 style={{ margin: '0 0 6px', fontSize: 15 }}>Insufficient Historical Data for {horizonDays}-Day Forecast</h3>
                  <p style={{ margin: 0, fontSize: 13 }}>{mlForecast.reason}</p>
                  <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                    JALRAKSHAK never fabricates predictions or accuracy metrics when QC-approved history is insufficient.
                  </p>
                </div>
              ) : (
                <>
                  {/* Training & Version Metadata */}
                  <div className="jr-panel" style={{ padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
                    <div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Selected Best Model</div>
                      <div style={{ fontSize: 15, fontWeight: 700 }}>{mlForecast?.selectedModel || 'Statistical'}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{mlForecast?.selectedModelEngine}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Model Version & Split</div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{mlForecast?.modelVersion}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        Train: {mlForecast?.trainingMetadata?.trainSplit?.count ?? '—'}d | Val: {mlForecast?.trainingMetadata?.validationSplit?.count ?? '—'}d | Test: {mlForecast?.trainingMetadata?.testSplit?.count ?? '—'}d
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>QC-Approved Days Used</div>
                      <div style={{ fontSize: 15, fontWeight: 700 }}>{mlData.provenance?.qcSummary?.validatedDays ?? '—'}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        Excluded: {(mlData.provenance?.qcSummary?.flaggedCount || 0) + (mlData.provenance?.qcSummary?.rejectedCount || 0)} bad rows
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Extraction Stage Forecast</div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#d97706' }}>Verified Inputs Required</div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Never fabricated</div>
                    </div>
                  </div>

                  {/* Charts: Backtest Actual vs Predicted + Future Forecast with 90% PI */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
                    <div className="jr-panel" style={{ padding: 16 }}>
                      <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Chronological Test Split: Actual vs. Predicted</h3>
                      <div style={{ width: '100%', height: 250 }}>
                        <ResponsiveContainer>
                          <ComposedChart data={mlForecast?.backtestActualVsPredicted || []}>
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                            <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                            <YAxis tick={{ fontSize: 11 }} />
                            <Tooltip />
                            <Legend />
                            <Line type="monotone" dataKey="actualM" name="Actual (m)" stroke="#0f172a" strokeWidth={2} dot={false} />
                            <Line type="monotone" dataKey="predictedM" name="Predicted (m)" stroke="#2563eb" strokeWidth={2} strokeDasharray="4 2" dot={false} />
                          </ComposedChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="jr-panel" style={{ padding: 16 }}>
                      <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>{horizonDays}-Day Future Forecast (with 90% Prediction Interval)</h3>
                      <div style={{ width: '100%', height: 250 }}>
                        <ResponsiveContainer>
                          <ComposedChart data={forecastChartData}>
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                            <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                            <YAxis tick={{ fontSize: 11 }} />
                            <Tooltip />
                            <Legend />
                            <Area type="monotone" dataKey="upper" name="90% PI Upper" stroke="none" fill="#93c5fd" fillOpacity={0.25} />
                            <Area type="monotone" dataKey="lower" name="90% PI Lower" stroke="none" fill="#ffffff" fillOpacity={0.01} />
                            <Line type="monotone" dataKey="predicted" name="Predicted Level (m)" stroke="#1d4ed8" strokeWidth={2.2} dot={false} />
                          </ComposedChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>

                  {/* Unified Honest Model Comparison Table */}
                  <div className="jr-panel" style={{ padding: 18 }}>
                    <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>Model Performance Comparison (Zero-Leakage Test Split)</h3>
                    <div style={{ overflowX: 'auto' }}>
                      <table className="jr-table">
                        <thead>
                          <tr>
                            <th>Model</th>
                            <th>Tier</th>
                            <th>Engine</th>
                            <th>RMSE (m)</th>
                            <th>MAE (m)</th>
                            <th>MAPE (%)</th>
                            <th>R²</th>
                            <th>Dir. Acc (%)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(mlData.combinedModelComparison || []).map((m) => (
                            <tr key={`${m.modelName}-${m.tier}`}>
                              <td><strong>{m.modelName}</strong></td>
                              <td>{m.tier}</td>
                              <td style={{ fontSize: 12 }}>{m.engine}</td>
                              <td><strong>{m.rmse ?? '—'}</strong></td>
                              <td>{m.mae ?? '—'}</td>
                              <td>{m.mapePct ?? '—'}</td>
                              <td>{m.rSquared ?? '—'}</td>
                              <td>{m.directionalAccuracyPct ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}

              {/* Real-Time Anomaly Detection Panel */}
              <div className="jr-panel" style={{ padding: 18 }}>
                <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>
                  <AlertTriangle size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  ML Anomaly Detection ({mlForecast?.anomalyDetection?.method || 'IsolationForest + MAD'})
                </h3>
                <p style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--text-secondary)' }}>
                  Evaluated {mlForecast?.anomalyDetection?.totalEvaluated ?? 0} QC-approved observations — Detected{' '}
                  <strong>{mlForecast?.anomalyDetection?.anomaliesCount ?? 0}</strong> statistical/ML anomalies.
                </p>
                {(mlForecast?.anomalyDetection?.anomalies || []).length > 0 ? (
                  <table className="jr-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Value (m)</th>
                        <th>Step Delta (m)</th>
                        <th>Robust Z</th>
                        <th>Isolation Score</th>
                        <th>Severity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mlForecast.anomalyDetection.anomalies.map((a, idx) => (
                        <tr key={`${a.date}-${idx}`}>
                          <td>{a.date}</td>
                          <td>{a.value}</td>
                          <td>{a.stepDelta}</td>
                          <td>{a.robustZ}</td>
                          <td>{a.isolationScore}</td>
                          <td><strong>{a.severity}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                    <Activity size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                    No critical IsolationForest anomalies detected in the recent window.
                  </div>
                )}
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}

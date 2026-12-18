import { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  TrendingUp,
  TrendingDown,
  Minus,
  AlertTriangle,
  RefreshCw,
  Info,
  ShieldAlert,
  ArrowRight,
  Clock,
} from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { PERMISSIONS } from '../config/rbac';
import {
  fetchLiveForecasts,
  refreshLiveForecasts,
  proposePreventiveAction,
} from '../services/predictionService';
import {
  fetchModelPerformance,
  fetchStationMultiModelForecast,
} from '../services/intelligenceService';
import { ForecastLineChart } from '../components/charts/ForecastLineChart';
import { KpiCard } from '../components/ui/KpiCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState, ErrorState } from '../components/ui/States';

function formatDirectionIcon(direction) {
  if (direction === 'Rising') return <TrendingUp size={15} color="var(--status-safe)" />;
  if (direction === 'Falling') return <TrendingDown size={15} color="var(--status-critical)" />;
  return <Minus size={15} color="var(--text-secondary)" />;
}

export function GroundwaterForecasting() {
  const { session, reloadOfficers, can } = useJalrakshakData();
  const isSuperAdmin =
    can(PERMISSIONS.FORECASTING_REFRESH) || can(PERMISSIONS.FORECASTING_PROPOSE);

  const [horizonDays, setHorizonDays] = useState(15);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [payload, setPayload] = useState(null);

  // Filters
  const [tehsilFilter, setTehsilFilter] = useState('all');
  const [locationQuery, setLocationQuery] = useState('');
  const [selectedStationId, setSelectedStationId] = useState('');
  const [actionMsg, setActionMsg] = useState(null);
  const [proposingId, setProposingId] = useState(null);
  const [modelPerf, setModelPerf] = useState(null);
  const [extendedHorizon, setExtendedHorizon] = useState(30);
  const [stationCompare, setStationCompare] = useState(null);

  const loadForecasts = useCallback(
    async (horizon) => {
      if (!session?.access_token) return;
      setLoading(true);
      setError('');
      try {
        const res = await fetchLiveForecasts(horizon, session.access_token);
        setPayload(res);
      } catch (err) {
        setError(err?.response?.data?.message || err.message || 'Failed to load forecasts.');
      } finally {
        setLoading(false);
      }
    },
    [session]
  );

  useEffect(() => {
    if (!session?.access_token) return undefined;
    let active = true;
    fetchLiveForecasts(horizonDays, session.access_token)
      .then((res) => {
        if (!active) return;
        setPayload(res);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.response?.data?.message || err.message || 'Failed to load forecasts.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [horizonDays, session]);

  useEffect(() => {
    if (!session?.access_token) return undefined;
    let active = true;
    fetchModelPerformance(session.access_token, 30)
      .then((res) => {
        if (active) setModelPerf(res);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [session]);

  const allForecasts = useMemo(() => payload?.forecasts || [], [payload]);

  const tehsilOptions = useMemo(() => {
    const set = new Set(allForecasts.map((f) => f.tehsil).filter(Boolean));
    return [...set].sort();
  }, [allForecasts]);

  const filteredForecasts = useMemo(() => {
    const q = locationQuery.trim().toLowerCase();
    return allForecasts.filter((f) => {
      if (tehsilFilter !== 'all' && f.tehsil !== tehsilFilter) return false;
      if (
        q &&
        !String(f.stationName || '').toLowerCase().includes(q) &&
        !String(f.location || '').toLowerCase().includes(q) &&
        !String(f.stationId || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allForecasts, tehsilFilter, locationQuery]);

  const selectedForecast = useMemo(() => {
    const match = filteredForecasts.find((f) => f.stationId === selectedStationId);
    return (
      match ||
      filteredForecasts.find((f) => f.forecastAvailable) ||
      filteredForecasts[0] ||
      null
    );
  }, [filteredForecasts, selectedStationId]);

  useEffect(() => {
    if (!session?.access_token || !selectedForecast?.stationId) return undefined;
    let active = true;
    fetchStationMultiModelForecast(selectedForecast.stationId, extendedHorizon, session.access_token)
      .then((res) => {
        if (active) setStationCompare(res);
      })
      .catch(() => {
        if (active) setStationCompare(null);
      });
    return () => {
      active = false;
    };
  }, [session, selectedForecast?.stationId, extendedHorizon]);

  const earlyWarnings = useMemo(
    () => allForecasts.filter((f) => f.forecastAvailable && f.crisisWarning),
    [allForecasts]
  );

  async function handleRefreshLive() {
    if (!session?.access_token) return;
    setRefreshing(true);
    setActionMsg(null);
    try {
      const res = await refreshLiveForecasts(horizonDays, session.access_token);
      setPayload(res);
      const synced = res.liveSync?.syncedStations ?? 0;
      setActionMsg({
        type: 'success',
        text: `Synced ${synced} live India-WRIS station updates and refreshed ${res.forecastableCount} station forecasts in Supabase.`,
      });
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Refresh failed.',
      });
    } finally {
      setRefreshing(false);
    }
  }

  async function handleProposeAction(stationId) {
    if (!session?.access_token) return;
    setProposingId(stationId);
    setActionMsg(null);
    try {
      const res = await proposePreventiveAction(stationId, horizonDays, session.access_token);
      setActionMsg({
        type: res.alreadyExists ? 'warning' : 'success',
        text: res.message,
      });
      await reloadOfficers();
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Could not propose action.',
      });
    } finally {
      setProposingId(null);
    }
  }

  if (loading && !payload) return <LoadingState message="Computing Nagpur groundwater forecasts..." />;
  if (error) return <ErrorState message={error} onRetry={() => loadForecasts(horizonDays)} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Header & Controls */}
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h1 style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--accent-primary)' }}>
              <TrendingUp size={17} />
              Groundwater Forecasting & Early Crisis Prediction
            </h1>
            <p className="jr-panel-subtitle">
              Explainable damped linear-trend predictions from historical DWLR + live India-WRIS readings
              {payload?.generatedAt ? ` · Generated ${new Date(payload.generatedAt).toLocaleString()}` : ''}
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="jr-filter-group">
              {[7, 15, 30].map((d) => (
                <button
                  key={d}
                  className={`jr-filter-pill ${horizonDays === d ? 'active' : ''}`}
                  onClick={() => setHorizonDays(d)}
                >
                  Next {d} Days
                </button>
              ))}
            </div>

            {isSuperAdmin && (
              <button
                className="jr-btn sm primary"
                disabled={refreshing}
                onClick={handleRefreshLive}
              >
                <RefreshCw size={13} className={refreshing ? 'jr-spin' : ''} />
                {refreshing ? 'Syncing & Forecasting...' : 'Sync India-WRIS & Refresh'}
              </button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div
          style={{
            padding: '12px 16px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: 10,
            background: 'var(--bg-elevated)',
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5 }}>
            <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>Filter by Tehsil</span>
            <select
              className="jr-select"
              value={tehsilFilter}
              onChange={(e) => {
                setTehsilFilter(e.target.value);
                setSelectedStationId('');
              }}
            >
              <option value="all">All Permitted Tehsils ({allForecasts.length})</option>
              {tehsilOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5 }}>
            <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>Filter Location / ID</span>
            <input
              type="text"
              className="jr-input"
              placeholder="Search station or location..."
              value={locationQuery}
              onChange={(e) => setLocationQuery(e.target.value)}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5 }}>
            <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>Monitoring Station</span>
            <select
              className="jr-select"
              value={selectedForecast?.stationId || ''}
              onChange={(e) => setSelectedStationId(e.target.value)}
            >
              {filteredForecasts.map((f) => (
                <option key={f.stationId} value={f.stationId}>
                  {f.stationId} — {f.stationName} ({f.forecastAvailable ? f.predictedRisk : 'Insufficient Data'})
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {actionMsg && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            background:
              actionMsg.type === 'error'
                ? 'var(--status-critical-dim)'
                : actionMsg.type === 'warning'
                  ? 'var(--status-moderate-dim)'
                  : 'var(--status-safe-dim)',
            border: `1px solid ${
              actionMsg.type === 'error'
                ? 'var(--status-critical-border)'
                : actionMsg.type === 'warning'
                  ? 'var(--status-moderate-border)'
                  : 'var(--status-safe-border)'
            }`,
            fontSize: 12.5,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <span>{actionMsg.text}</span>
          <Link to="/actions" className="jr-btn sm">
            Open Action Management <ArrowRight size={12} />
          </Link>
        </div>
      )}

      {/* Selected Station Forecast Details */}
      {selectedForecast && (
        <>
          {selectedForecast.isStale && (
            <div
              className="jr-panel"
              style={{
                padding: '11px 15px',
                borderLeft: '4px solid var(--status-moderate)',
                background: 'var(--status-moderate-dim)',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 12.5,
              }}
            >
              <Clock size={16} color="var(--status-moderate)" style={{ flexShrink: 0 }} />
              <div>
                <strong>{selectedForecast.staleWarning}</strong>
              </div>
            </div>
          )}

          {!selectedForecast.forecastAvailable ? (
            <div className="jr-panel" style={{ padding: 24, textAlign: 'center' }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--status-moderate)' }}>
                Insufficient Data for Forecasting
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 6 }}>
                {selectedForecast.stationName} ({selectedForecast.stationId}): {selectedForecast.reason}
              </p>
            </div>
          ) : (
            <>
              {/* Forecast KPI Summary Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: 12 }}>
                <KpiCard
                  label="Latest Recorded Level"
                  value={`${selectedForecast.currentLevelMeter} m`}
                  icon={Info}
                  accent="cyan"
                  description={`Measured on ${selectedForecast.latestMeasurementDate} (raw telemetry)`}
                />
                <KpiCard
                  label={`Predicted (+${horizonDays}d)`}
                  value={`${selectedForecast.predictedLevelMeter} m`}
                  icon={TrendingUp}
                  accent={selectedForecast.predictedRisk === 'Critical' ? 'critical' : selectedForecast.predictedRisk === 'High' || selectedForecast.predictedRisk === 'Moderate' ? 'moderate' : 'safe'}
                  description={`Target date: ${selectedForecast.predictedDate} (${selectedForecast.predictedChangeMeter >= 0 ? '+' : ''}${selectedForecast.predictedChangeMeter} m)`}
                />
                <div className="jr-kpi-card">
                  <div className="jr-kpi-label">Forecast Direction & Risk</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                    {formatDirectionIcon(selectedForecast.direction)}
                    <span style={{ fontSize: 18, fontWeight: 700 }}>{selectedForecast.direction}</span>
                  </div>
                  <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <StatusBadge
                      status={selectedForecast.predictedRisk === 'Safe' ? 'safe' : selectedForecast.predictedRisk === 'Moderate' ? 'moderate' : 'critical'}
                      label={`Risk: ${selectedForecast.predictedRisk}`}
                    />
                    <span className="jr-badge info">Confidence: {selectedForecast.confidence}</span>
                  </div>
                </div>
                <div className="jr-kpi-card">
                  <div className="jr-kpi-label">Backtest Accuracy (Held-Out)</div>
                  {selectedForecast.backtest?.evaluated ? (
                    <>
                      <div className="mono" style={{ fontSize: 16, fontWeight: 700, marginTop: 6 }}>
                        MAE {selectedForecast.backtest.maeMeter} m · RMSE {selectedForecast.backtest.rmseMeter} m
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 6 }}>
                        90% Interval: [{selectedForecast.lowerBoundMeter} m, {selectedForecast.upperBoundMeter} m]
                      </div>
                    </>
                  ) : (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
                      {selectedForecast.backtest?.note || 'Held-out validation unavailable'}
                    </div>
                  )}
                </div>
              </div>

              {/* Interactive Recharts Forecast Chart + Risk Explanation */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1fr', gap: 16 }}>
                <div className="jr-panel">
                  <div className="jr-panel-header">
                    <div className="jr-panel-title-group">
                      <div className="jr-panel-title">
                        {selectedForecast.stationName} ({selectedForecast.stationId}) — {horizonDays}-Day Trajectory
                      </div>
                      <div className="jr-panel-subtitle">
                        Solid blue = historical telemetry · Dashed orange = {selectedForecast.model} prediction · Shaded = 90% uncertainty
                      </div>
                    </div>
                  </div>
                  <div className="jr-panel-body">
                    <ForecastLineChart
                      historicalSeries={selectedForecast.historicalSeries}
                      forecastSeries={selectedForecast.forecastSeries}
                      baselineDate={selectedForecast.latestMeasurementDate}
                      height={330}
                    />
                  </div>
                </div>

                <div className="jr-panel">
                  <div className="jr-panel-header">
                    <div className="jr-panel-title-group">
                      <div className="jr-panel-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <ShieldAlert size={16} color="var(--accent-primary)" />
                        Risk Explanation & Early Warning
                      </div>
                      <div className="jr-panel-subtitle">
                        Model transparency & preventive action trigger
                      </div>
                    </div>
                  </div>

                  <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                      {selectedForecast.explanation}
                    </div>

                    <div
                      style={{
                        padding: 10,
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                        fontSize: 12,
                      }}
                    >
                      <div><strong>Reference Convention:</strong> {selectedForecast.measurementUnit}</div>
                      <div><strong>Recent R² Fit:</strong> {selectedForecast.modelDetails?.recentRSquared ?? '—'}</div>
                      <div><strong>Blended Slope:</strong> {selectedForecast.modelDetails?.blendedSlopePerDayMeter} m/day</div>
                      <div><strong>Backtest Note:</strong> {selectedForecast.backtest?.note}</div>
                    </div>

                    {selectedForecast.crisisWarning && (
                      <div
                        style={{
                          padding: 12,
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--status-critical-dim)',
                          border: '1px solid var(--status-critical-border)',
                          fontSize: 12.5,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ fontWeight: 700, color: 'var(--status-critical)', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <AlertTriangle size={14} /> Early Groundwater Crisis Warning ({selectedForecast.predictedRisk})
                        </div>
                        {isSuperAdmin && (
                          <button
                            className="jr-btn sm primary"
                            disabled={proposingId === selectedForecast.stationId}
                            onClick={() => handleProposeAction(selectedForecast.stationId)}
                          >
                            {proposingId === selectedForecast.stationId
                              ? 'Creating Pending Review...'
                              : 'Propose Preventive Action (Pending Review)'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* Early Crisis Warnings Table across Permitted Stations */}
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <div className="jr-panel-title">
              District Early Crisis Warnings (+{horizonDays}-Day Horizon)
            </div>
            <div className="jr-panel-subtitle">
              Locations projected into Moderate, High, or Critical stress ({earlyWarnings.length} flagged)
            </div>
          </div>
          <span className="jr-badge critical">{earlyWarnings.length} Warnings</span>
        </div>

        <div className="jr-table-wrap">
          <table className="jr-table">
            <thead>
              <tr>
                <th>Station</th>
                <th>Tehsil</th>
                <th>Latest (Date)</th>
                <th>Predicted (+{horizonDays}d)</th>
                <th>Direction</th>
                <th>Predicted Risk</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {earlyWarnings.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
                    No early crisis warnings flagged for your permitted stations in the {horizonDays}-day horizon.
                  </td>
                </tr>
              ) : (
                earlyWarnings.map((w) => (
                  <tr
                    key={w.stationId}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setSelectedStationId(w.stationId)}
                  >
                    <td>
                      <div style={{ fontWeight: 600 }}>{w.stationName}</div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {w.stationId}
                      </div>
                    </td>
                    <td>{w.tehsil}</td>
                    <td className="mono">
                      {w.currentLevelMeter} m <span style={{ color: 'var(--text-muted)' }}>({w.latestMeasurementDate})</span>
                    </td>
                    <td className="mono">
                      {w.predictedLevelMeter} m ({w.predictedChangeMeter >= 0 ? '+' : ''}{w.predictedChangeMeter})
                    </td>
                    <td>{w.direction}</td>
                    <td>
                      <StatusBadge
                        status={w.predictedRisk === 'Safe' ? 'safe' : w.predictedRisk === 'Moderate' ? 'moderate' : 'critical'}
                        label={w.predictedRisk}
                      />
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {isSuperAdmin ? (
                        <button
                          className="jr-btn sm"
                          disabled={proposingId === w.stationId}
                          onClick={() => handleProposeAction(w.stationId)}
                        >
                          {proposingId === w.stationId ? 'Saving...' : 'Propose Action'}
                        </button>
                      ) : (
                        <button
                          className="jr-btn sm"
                          onClick={() => setSelectedStationId(w.stationId)}
                        >
                          Inspect
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Master Prompt 03: Multi-Model Backtest Leaderboard & Extended Horizons (7/30/90/180d) */}
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h2 style={{ fontSize: 15, fontWeight: 700 }}>
              Multi-Model Chronological Backtesting & Extended Forecast Horizons
            </h2>
            <p className="jr-panel-subtitle">
              Zero-leakage train/test comparison across 5 statistical models (7d, 30d, 90d, and 6-month where supported)
            </p>
          </div>
          <div className="jr-filter-group">
            {[7, 30, 90, 180].map((h) => (
              <button
                key={h}
                className={`jr-filter-pill ${extendedHorizon === h ? 'active' : ''}`}
                onClick={() => setExtendedHorizon(h)}
              >
                {h === 180 ? '6-MO (180D)' : `${h}D`}
              </button>
            ))}
          </div>
        </div>

        <div className="jr-panel-body jr-grid-2">
          {/* Selected Station Multi-Model Detail */}
          <div className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 13 }}>
                {selectedForecast?.stationName || 'Selected Station'} ({extendedHorizon}d Forecast)
              </strong>
              {stationCompare?.forecast && (
                <StatusBadge
                  status={stationCompare.forecast.forecastAvailable ? 'safe' : 'moderate'}
                  label={stationCompare.forecast.status}
                />
              )}
            </div>
            {stationCompare?.forecast ? (
              stationCompare.forecast.forecastAvailable ? (
                <>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    <strong>Selected Model:</strong> {stationCompare.forecast.model?.label} ({stationCompare.forecast.model?.version}) ·{' '}
                    <strong>Interval:</strong> {stationCompare.forecast.intervalType}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    <strong>Predicted End ({stationCompare.forecast.predictedEndObservation?.date}):</strong>{' '}
                    <span className="mono">{stationCompare.forecast.predictedEndObservation?.predictedLevelM} m</span>{' '}
                    (90% PI: {stationCompare.forecast.predictedEndObservation?.predictionInterval90Pct?.lowerM} to{' '}
                    {stationCompare.forecast.predictedEndObservation?.predictionInterval90Pct?.upperM} m)
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    <strong>Direction:</strong> {stationCompare.forecast.predictedDirection} ·{' '}
                    <strong>Holdout RMSE:</strong> <span className="mono">{stationCompare.forecast.backtest?.bestRmse ?? '—'} m</span> ·{' '}
                    <strong>MAE:</strong> <span className="mono">{stationCompare.forecast.backtest?.bestMae ?? '—'} m</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {(stationCompare.forecast.limitations || []).join(' ')}
                  </div>
                </>
              ) : (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {(stationCompare.forecast.limitations || []).join(' ')}
                </div>
              )
            ) : (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Loading multi-model comparison...</div>
            )}
          </div>

          {/* District Model Performance Leaderboard */}
          <div className="jr-panel-elevated" style={{ padding: 14, overflowX: 'auto' }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
              Nagpur Chronological Backtest Leaderboard ({modelPerf?.evaluatedStations ?? 0} Stations Evaluated)
            </div>
            {modelPerf?.leaderboard?.length > 0 ? (
              <table className="jr-table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Wins</th>
                    <th>Avg RMSE</th>
                    <th>Avg MAE</th>
                    <th>Beats Baseline</th>
                  </tr>
                </thead>
                <tbody>
                  {modelPerf.leaderboard.map((row) => (
                    <tr key={row.model}>
                      <td style={{ fontWeight: 600, fontSize: 12 }}>{row.label}</td>
                      <td className="mono">{row.wins}</td>
                      <td className="mono">{row.avgRmseM} m</td>
                      <td className="mono">{row.avgMaeM} m</td>
                      <td className="mono">{row.beatsPersistencePct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Computing chronological backtest metrics...</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

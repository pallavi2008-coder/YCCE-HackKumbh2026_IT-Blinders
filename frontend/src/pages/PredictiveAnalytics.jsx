import { useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TrendingUp, Info, ArrowRight } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { getTrendSeriesForScope } from '../services/monitoringService';
import { computeForecastSummary } from '../services/predictionService';
import { GroundwaterTrendChart } from '../components/charts/GroundwaterTrendChart';
import { StationComparisonChart } from '../components/charts/StationComparisonChart';
import { WhatIfSimulator } from '../components/decisions/WhatIfSimulator';
import { CrisisTimeline } from '../components/ui/CrisisTimeline';
import { ExplainableRiskCard } from '../components/ui/ExplainableRiskCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState, ErrorState } from '../components/ui/States';
import { getRiskLabel } from '../utils/groundwaterUtils';

export function PredictiveAnalytics() {
  const { loading, error, refreshData, stations, preferences, openStationDrawer } = useJalrakshakData();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramStation = searchParams.get('station');

  const [manualStationId, setManualStationId] = useState(null);
  const [horizonDays, setHorizonDays] = useState(60);

  const selectedStationId = manualStationId || paramStation || 'DWLR-NGP-05';

  function handleSelectStation(id) {
    setManualStationId(id);
    if (paramStation) {
      setSearchParams({ station: id }, { replace: true });
    }
  }

  const selectedStation = useMemo(
    () => stations.find((s) => s.id === selectedStationId) || stations[0] || null,
    [stations, selectedStationId]
  );

  const series = useMemo(() => {
    if (!stations.length) return [];
    const base = getTrendSeriesForScope(stations, selectedStationId, '90D');
    return base.filter((pt) => pt.daysFromNow <= horizonDays);
  }, [stations, selectedStationId, horizonDays]);

  const forecastRows = useMemo(
    () => computeForecastSummary(stations, horizonDays),
    [stations, horizonDays]
  );

  const transitioningRows = useMemo(
    () => forecastRows.filter((r) => r.willTransition),
    [forecastRows]
  );

  if (loading && stations.length === 0) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={refreshData} />;
  if (!selectedStation) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Historical vs Forecast Chart */}
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h1 style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <TrendingUp size={16} color="var(--accent-primary)" />
              Predictive Groundwater Analytics
            </h1>
            <p className="jr-panel-subtitle">
              Observed 90-day trajectory vs deterministic slope-anchored forecast horizon with uncertainty bounds
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <select
              className="jr-select"
              value={selectedStation.id}
              onChange={(e) => handleSelectStation(e.target.value)}
            >
              {stations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} — {s.name}
                </option>
              ))}
            </select>

            <div className="jr-filter-group">
              {[30, 60, 90].map((d) => (
                <button
                  key={d}
                  className={`jr-filter-pill ${horizonDays === d ? 'active' : ''}`}
                  onClick={() => setHorizonDays(d)}
                >
                  +{d}D HORIZON
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="jr-panel-body jr-grid-analytics">
          <div>
            <GroundwaterTrendChart
              data={series}
              showConfidence={preferences.showForecastConfidence}
              height={310}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: 'var(--accent-primary)' }}>
                <Info size={14} /> Prediction Basis & Transparency
              </div>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Forecasts blend each station&apos;s 30-day drawdown slope (85% weight) and 90-day seasonal trend (15% weight)
                with confidence intervals scaled by observed pumping variance ({selectedStation.fluctuationIndex}).
                Forecast curves are strictly separated from measured DWLR telemetry.
              </p>
            </div>

            <CrisisTimeline station={selectedStation} />
          </div>
        </div>
      </div>

      {/* Signature Feature B: What-If Crisis Simulator */}
      <WhatIfSimulator
        stations={stations}
        selectedStationId={selectedStation.id}
        onSelectStation={handleSelectStation}
      />

      {/* Risk Transition Forecast + Station Depth Comparison */}
      <div className="jr-grid-2">
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h3 className="jr-panel-title">Projected Risk Tier Transitions (+{horizonDays} Days)</h3>
              <p className="jr-panel-subtitle">
                Stations projected to escalate under current drawdown trajectories
              </p>
            </div>
            <span className="jr-badge moderate tabular-nums">{transitioningRows.length} Transitions</span>
          </div>

          <div className="jr-table-wrap">
            <table className="jr-table">
              <thead>
                <tr>
                  <th>Station</th>
                  <th>Current</th>
                  <th>Projected (+{horizonDays}d)</th>
                  <th>Risk Shift</th>
                  <th>Confidence</th>
                </tr>
              </thead>
              <tbody>
                {(transitioningRows.length > 0 ? transitioningRows : forecastRows.slice(0, 6)).map((row) => (
                  <tr key={row.stationId} onClick={() => openStationDrawer(row.stationId)}>
                    <td>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--accent-primary)' }}>{row.stationId}</div>
                      <div style={{ fontWeight: 600, fontSize: 12 }}>{row.tehsil}</div>
                    </td>
                    <td className="mono tabular-nums">{row.currentLevelM} m</td>
                    <td className="mono tabular-nums" style={{ color: row.deltaM > 0 ? 'var(--status-critical)' : 'var(--status-safe)', fontWeight: 600 }}>
                      {row.projectedLevelM} m ({row.deltaM >= 0 ? `+${row.deltaM}` : row.deltaM})
                    </td>
                    <td>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <StatusBadge status={row.currentRisk} label={getRiskLabel(row.currentRisk)} dot={false} />
                        <ArrowRight size={12} color="var(--text-muted)" />
                        <StatusBadge status={row.projectedRisk} label={getRiskLabel(row.projectedRisk)} dot={false} />
                      </div>
                    </td>
                    <td className="mono tabular-nums">{row.confidencePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h3 className="jr-panel-title">Top 10 Deepest Stations vs Critical Threshold</h3>
              <p className="jr-panel-subtitle">Cross-station comparison of current depth against critical limits</p>
            </div>
          </div>
          <div className="jr-panel-body">
            <StationComparisonChart stations={stations} height={275} />
          </div>
        </div>
      </div>

      {/* Explainability Card for active station */}
      <ExplainableRiskCard station={selectedStation} />
    </div>
  );
}

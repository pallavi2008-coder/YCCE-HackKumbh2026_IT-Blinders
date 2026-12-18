import { useState, useMemo } from 'react';
import { SlidersHorizontal, RotateCcw, AlertCircle } from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
} from 'recharts';
import { runWhatIfSimulation } from '../../services/predictionService';
import { StatusBadge } from '../ui/StatusBadge';
import { getRiskLabel } from '../../utils/groundwaterUtils';

export function WhatIfSimulator({ stations, selectedStationId, onSelectStation }) {
  const [extractionStressPct, setExtractionStressPct] = useState(25);
  const [rechargeDeficitPct, setRechargeDeficitPct] = useState(15);
  const [inspectionDelayDays, setInspectionDelayDays] = useState(15);
  const [horizonDays, setHorizonDays] = useState(60);

  const station = useMemo(
    () => stations.find((s) => s.id === selectedStationId) || stations[0],
    [stations, selectedStationId]
  );

  const simulation = useMemo(() => {
    if (!station) return null;
    return runWhatIfSimulation(station, {
      extractionStressPct,
      rechargeDeficitPct,
      inspectionDelayDays,
      horizonDays,
    });
  }, [station, extractionStressPct, rechargeDeficitPct, inspectionDelayDays, horizonDays]);

  if (!station || !simulation) return null;

  return (
    <div className="jr-panel">
      <div className="jr-panel-header">
        <div className="jr-panel-title-group">
          <h3 className="jr-panel-title">
            <SlidersHorizontal size={15} color="var(--accent-primary)" />
            What-If Crisis Simulator
          </h3>
          <p className="jr-panel-subtitle">
            Deterministic scenario model projecting extraction stress, recharge deficit, and inspection delay outcomes
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="jr-select"
            value={station.id}
            onChange={(e) => onSelectStation?.(e.target.value)}
            aria-label="Select station for simulation"
          >
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id} — {s.name}
              </option>
            ))}
          </select>

          <button
            className="jr-btn sm"
            onClick={() => {
              setExtractionStressPct(25);
              setRechargeDeficitPct(15);
              setInspectionDelayDays(15);
              setHorizonDays(60);
            }}
          >
            <RotateCcw size={12} /> Reset
          </button>
        </div>
      </div>

      <div className="jr-panel-body jr-grid-analytics">
        {/* Chart Output */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
            <div className="jr-panel-elevated" style={{ padding: '10px 12px' }}>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Baseline (+{horizonDays}d)
              </div>
              <div className="tabular-nums" style={{ fontSize: 18, fontWeight: 700, color: 'var(--accent-primary)' }}>
                {simulation.endLevelBaseline} m
              </div>
            </div>

            <div className="jr-panel-elevated" style={{ padding: '10px 12px' }}>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Simulated (+{horizonDays}d)
              </div>
              <div className="tabular-nums" style={{ fontSize: 18, fontWeight: 700, color: 'var(--status-critical)' }}>
                {simulation.endLevelSimulated} m
              </div>
            </div>

            <div className="jr-panel-elevated" style={{ padding: '10px 12px' }}>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Projected Tier
              </div>
              <div style={{ marginTop: 4 }}>
                <StatusBadge status={simulation.projectedRisk} label={getRiskLabel(simulation.projectedRisk)} />
              </div>
            </div>
          </div>

          <div style={{ width: '100%', height: 245 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={simulation.chartData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.11)" />
                <XAxis dataKey="day" tick={{ fill: '#94A3B8', fontSize: 11 }} tickLine={false} />
                <YAxis reversed domain={['auto', 'auto']} tick={{ fill: '#94A3B8', fontSize: 11 }} tickLine={false} unit=" m" width={46} />
                <Tooltip
                  contentStyle={{
                    background: '#122438',
                    border: '1px solid rgba(148,163,184,0.28)',
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11.5 }} />
                <ReferenceLine
                  y={station.criticalThresholdM}
                  stroke="#F05252"
                  strokeDasharray="5 4"
                  label={{ value: `Critical (${station.criticalThresholdM}m)`, fill: '#F05252', fontSize: 11, position: 'insideTopRight' }}
                />
                <Line type="monotone" dataKey="baseline" name="Baseline Trend (m bgl)" stroke="#35D6E8" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="simulated" name="Stress Scenario (m bgl)" stroke="#F59E0B" strokeWidth={2.4} strokeDasharray="5 3" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Sliders & Explicit Assumptions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                <span>Extraction Stress Change</span>
                <strong className="mono tabular-nums" style={{ color: extractionStressPct > 0 ? 'var(--status-moderate)' : 'var(--status-safe)' }}>
                  {extractionStressPct >= 0 ? `+${extractionStressPct}%` : `${extractionStressPct}%`}
                </strong>
              </div>
              <input
                type="range"
                min={-30}
                max={60}
                step={5}
                value={extractionStressPct}
                onChange={(e) => setExtractionStressPct(Number(e.target.value))}
                className="jr-slider"
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                <span>Recharge Deficit</span>
                <strong className="mono tabular-nums">{rechargeDeficitPct}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={50}
                step={5}
                value={rechargeDeficitPct}
                onChange={(e) => setRechargeDeficitPct(Number(e.target.value))}
                className="jr-slider"
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                <span>Field Inspection Delay</span>
                <strong className="mono tabular-nums">{inspectionDelayDays} days</strong>
              </div>
              <input
                type="range"
                min={0}
                max={45}
                step={5}
                value={inspectionDelayDays}
                onChange={(e) => setInspectionDelayDays(Number(e.target.value))}
                className="jr-slider"
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                <span>Simulation Horizon</span>
                <strong className="mono tabular-nums">{horizonDays} days</strong>
              </div>
              <div className="jr-filter-group">
                {[30, 60, 90].map((d) => (
                  <button
                    key={d}
                    className={`jr-filter-pill ${horizonDays === d ? 'active' : ''}`}
                    onClick={() => setHorizonDays(d)}
                  >
                    {d} Days
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="jr-panel-elevated" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700, color: 'var(--accent-primary)' }}>
              <AlertCircle size={13} /> Explicit Scenario Assumptions
            </div>
            <ul style={{ margin: 0, paddingLeft: 16, fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {simulation.assumptions.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

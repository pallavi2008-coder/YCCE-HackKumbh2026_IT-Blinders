import { useCallback, useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { Droplets, CloudRain, Gauge, Layers, PlusCircle } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { PERMISSIONS } from '../config/rbac';
import {
  fetchDistrictRechargeExtraction,
  fetchHydrometAdapters,
  fetchStationRechargeExtraction,
  submitExtractionAssessment,
} from '../services/intelligenceService';
import { KpiCard } from '../components/ui/KpiCard';
import { LoadingState, ErrorState } from '../components/ui/States';

export function RechargeExtractionAnalytics() {
  const { accessToken, stations, can } = useJalrakshakData();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [districtData, setDistrictData] = useState(null);
  const [hydromet, setHydromet] = useState(null);
  const [selectedStationId, setSelectedStationId] = useState('');
  const effectiveStationId = selectedStationId || stations[0]?.id || '';
  const [stationData, setStationData] = useState(null);
  const [stationLoading, setStationLoading] = useState(false);

  // Verified GEC-2015 extraction input form
  const [extForm, setExtForm] = useState({
    tehsil: 'Nagpur',
    assessmentYear: '2024-25',
    annualExtractableResourceHam: '',
    annualGroundwaterExtractionHam: '',
    sourceReference: 'CGWB / GSDA Dynamic Ground Water Resources Assessment',
  });
  const [extSaving, setExtSaving] = useState(false);
  const [extMsg, setExtMsg] = useState('');

  const loadDistrict = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const [dist, hydro] = await Promise.all([
        fetchDistrictRechargeExtraction(accessToken),
        fetchHydrometAdapters(accessToken),
      ]);
      setDistrictData(dist);
      setHydromet(hydro);
    } catch (err) {
      setError(err?.response?.data?.message || err.message || 'Failed to load Recharge & Extraction Analytics.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    Promise.all([
      fetchDistrictRechargeExtraction(accessToken),
      fetchHydrometAdapters(accessToken),
    ])
      .then(([dist, hydro]) => {
        if (!active) return;
        setDistrictData(dist);
        setHydromet(hydro);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.response?.data?.message || err.message || 'Failed to load Recharge & Extraction Analytics.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken || !effectiveStationId) return;
    let cancelled = false;
    Promise.resolve()
      .then(() => {
        if (!cancelled) setStationLoading(true);
        return fetchStationRechargeExtraction(effectiveStationId, accessToken);
      })
      .then((res) => {
        if (!cancelled) setStationData(res);
      })
      .catch(() => {
        if (!cancelled) setStationData(null);
      })
      .finally(() => {
        if (!cancelled) setStationLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, effectiveStationId]);

  const handleExtractionSubmit = async (e) => {
    e.preventDefault();
    setExtSaving(true);
    setExtMsg('');
    try {
      const res = await submitExtractionAssessment(extForm, accessToken);
      setExtMsg(
        `Saved verified GEC-2015 assessment for ${res.record.tehsil}: Extraction Stage = ${res.record.extractionStagePct}% (${res.record.cgwbCategory}).`
      );
      await loadDistrict();
      if (effectiveStationId) {
        const stRes = await fetchStationRechargeExtraction(effectiveStationId, accessToken);
        setStationData(stRes);
      }
    } catch (err) {
      setExtMsg(`Error: ${err?.response?.data?.message || err.message}`);
    } finally {
      setExtSaving(false);
    }
  };

  if (loading) return <LoadingState message="Computing Recharge & Extraction Analytics..." />;
  if (error) return <ErrorState message={error} onRetry={loadDistrict} />;

  const ind = stationData?.indicators;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="jr-panel" style={{ padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>Module 2 — Recharge & Extraction Analytics</h2>
          <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
            Daily/seasonal recharge indices, groundwater slope, rainfall-lag correlation, GEC-2015 extraction stage, and hydromet adapters
          </p>
        </div>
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
      </div>

      {/* Station Indicators KPI Grid */}
      {stationLoading ? (
        <LoadingState message="Computing station recharge & rainfall lag indicators..." />
      ) : ind ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <KpiCard
              label="Daily Recharge Index"
              value={ind.dailyRechargeIndex?.latestValue ?? 'N/A'}
              description={`30d Mean: ${ind.dailyRechargeIndex?.mean30dValue ?? 'N/A'} | ${ind.dailyRechargeIndex?.valueType}`}
              icon={Droplets}
            />
            <KpiCard
              label="Seasonal Recharge Index"
              value={ind.seasonalRechargeIndex?.value ?? 'N/A'}
              description={`Fluctuation: ${ind.seasonalRechargeIndex?.seasonalFluctuationM ?? 'N/A'} m | ${ind.seasonalRechargeIndex?.valueType}`}
              icon={CloudRain}
            />
            <KpiCard
              label="Groundwater Rate of Change"
              value={`${ind.groundwaterSlope?.annualizedRateMPerYear ?? 0} m/yr`}
              description={`Slope: ${ind.groundwaterSlope?.slopePerDayM ?? 0} m/day (R²=${ind.groundwaterSlope?.rSquared ?? 'N/A'})`}
              icon={Gauge}
            />
            <KpiCard
              label="GEC-2015 Extraction Stage"
              value={
                ind.extractionStage?.available
                  ? `${ind.extractionStage.extractionStagePct}%`
                  : 'Inputs Required'
              }
              description={
                ind.extractionStage?.available
                  ? `CGWB Category: ${ind.extractionStage.cgwbCategory}`
                  : 'Never fabricated — upload verified GEC-2015 data'
              }
              icon={Layers}
            />
          </div>

          {/* Daily Recharge & Rainfall Chart + Seasonal Fluctuation */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
            <div className="jr-panel" style={{ padding: 16 }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Daily Recharge Index & Rainfall Response</h3>
              <div style={{ width: '100%', height: 260 }}>
                <ResponsiveContainer>
                  <ComposedChart data={stationData.dailyChartSeries || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="left" domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar yAxisId="right" dataKey="rainfallMm" name="Rainfall (mm)" fill="#38bdf8" opacity={0.6} />
                    <Line yAxisId="left" type="monotone" dataKey="dailyRechargeIndex" name="Daily Recharge Index" stroke="#16a34a" strokeWidth={2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <p style={{ margin: '8px 0 0', fontSize: 11, color: 'var(--text-secondary)' }}>
                <strong>Formula:</strong> {ind.dailyRechargeIndex?.formula} — {ind.dailyRechargeIndex?.assumptions}
              </p>
            </div>

            <div className="jr-panel" style={{ padding: 16 }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Rainfall vs. Groundwater Lag Analysis</h3>
              <p style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--text-secondary)' }}>
                {ind.rainfallCorrelation?.lagAnalysis?.note}
              </p>
              <table className="jr-table">
                <thead>
                  <tr>
                    <th>Lag (Days)</th>
                    <th>Pearson r</th>
                    <th>Overlapping Pairs</th>
                  </tr>
                </thead>
                <tbody>
                  {(ind.rainfallCorrelation?.lagAnalysis?.lags || []).map((l) => (
                    <tr key={l.lagDays}>
                      <td>{l.lagDays} days</td>
                      <td><strong>{l.correlationR !== null ? l.correlationR : 'Insufficient overlap'}</strong></td>
                      <td>{l.samplePairs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ marginTop: 12, fontSize: 12 }}>
                <strong>Seasonal Averages:</strong> Pre-Monsoon: {ind.seasonalRechargeIndex?.preMonsoonAvgM ?? 'N/A'} m | Monsoon:{' '}
                {ind.seasonalRechargeIndex?.monsoonAvgM ?? 'N/A'} m | Post-Monsoon:{' '}
                {ind.seasonalRechargeIndex?.postMonsoonAvgM ?? 'N/A'} m
              </div>
            </div>
          </div>
        </>
      ) : null}

      {/* District / Tehsil Aggregation Table */}
      <div className="jr-panel" style={{ padding: 18 }}>
        <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>District & Tehsil-Level Recharge / Extraction Aggregation</h3>
        <div style={{ overflowX: 'auto', maxHeight: 280 }}>
          <table className="jr-table">
            <thead>
              <tr>
                <th>Tehsil</th>
                <th>Stations</th>
                <th>Avg Depth (m)</th>
                <th>30d Change (m)</th>
                <th>Recharge Index</th>
                <th>Extraction Stage %</th>
                <th>CGWB Category</th>
              </tr>
            </thead>
            <tbody>
              {(districtData?.tehsilAggregation || []).map((t) => (
                <tr key={t.tehsil}>
                  <td><strong>{t.tehsil}</strong></td>
                  <td>{t.stationCount} ({t.criticalCount} crit)</td>
                  <td>{t.avgDepthBglM ?? '—'}</td>
                  <td>{t.avgChange30dM ?? '—'}</td>
                  <td>{t.tehsilRechargeIndex ?? '—'}</td>
                  <td>{t.extractionStagePct !== null ? `${t.extractionStagePct}%` : 'Verified inputs required'}</td>
                  <td>{t.cgwbCategory}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Verified GEC-2015 Extraction Assessment Form */}
      {can(PERMISSIONS.TELEMETRY_WRITE) && (
        <div className="jr-panel" style={{ padding: 18 }}>
          <h3 style={{ margin: '0 0 6px', fontSize: 15 }}>
            <PlusCircle size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            Record Verified GEC-2015 Groundwater Extraction Assessment
          </h3>
          <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--text-secondary)' }}>
            Formula: Stage (%) = (Annual Groundwater Extraction / Annual Extractable Resource) × 100. Only verified CGWB/GSDA inputs should be recorded.
          </p>
          <form onSubmit={handleExtractionSubmit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            <input
              className="jr-input"
              placeholder="Tehsil (e.g. Hingna)"
              value={extForm.tehsil}
              onChange={(e) => setExtForm({ ...extForm, tehsil: e.target.value })}
              required
            />
            <input
              className="jr-input"
              placeholder="Assessment Year (e.g. 2024-25)"
              value={extForm.assessmentYear}
              onChange={(e) => setExtForm({ ...extForm, assessmentYear: e.target.value })}
              required
            />
            <input
              className="jr-input"
              type="number"
              step="0.01"
              placeholder="Extractable Resource (HAM)"
              value={extForm.annualExtractableResourceHam}
              onChange={(e) => setExtForm({ ...extForm, annualExtractableResourceHam: e.target.value })}
              required
            />
            <input
              className="jr-input"
              type="number"
              step="0.01"
              placeholder="Annual Extraction (HAM)"
              value={extForm.annualGroundwaterExtractionHam}
              onChange={(e) => setExtForm({ ...extForm, annualGroundwaterExtractionHam: e.target.value })}
              required
            />
            <input
              className="jr-input"
              placeholder="Official Source Reference"
              value={extForm.sourceReference}
              onChange={(e) => setExtForm({ ...extForm, sourceReference: e.target.value })}
              required
            />
            <button type="submit" className="jr-btn primary" disabled={extSaving}>
              {extSaving ? 'Saving...' : 'Save Verified Assessment'}
            </button>
          </form>
          {extMsg && <p style={{ margin: '10px 0 0', fontSize: 12, fontWeight: 600 }}>{extMsg}</p>}
        </div>
      )}

      {/* Hydrometeorological & Geospatial Adapters Registry */}
      <div className="jr-panel" style={{ padding: 18 }}>
        <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>Hydrometeorological & Geospatial Integration Adapters</h3>
        <div style={{ overflowX: 'auto' }}>
          <table className="jr-table">
            <thead>
              <tr>
                <th>Source Adapter</th>
                <th>Category</th>
                <th>Integration Status</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {(hydromet?.adapters || []).map((a) => (
                <tr key={a.id}>
                  <td><strong>{a.name}</strong></td>
                  <td>{a.category}</td>
                  <td>
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: 999,
                        fontSize: 11,
                        fontWeight: 600,
                        background: a.liveConnected ? 'rgba(22,163,74,0.14)' : 'rgba(234,179,8,0.16)',
                        color: a.liveConnected ? '#15803d' : '#a16207',
                      }}
                    >
                      {a.status}
                    </span>
                  </td>
                  <td style={{ fontSize: 12 }}>{a.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

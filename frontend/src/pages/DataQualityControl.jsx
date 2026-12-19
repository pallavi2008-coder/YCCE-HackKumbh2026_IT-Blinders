import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, CheckCircle2, AlertTriangle, RefreshCw, Upload, Database } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { PERMISSIONS } from '../config/rbac';
import {
  fetchDistrictAnomalies,
  fetchGlobalDataQuality,
  fetchStationSensorQuality,
  ingestTelemetryBatch,
  runSmartQcPipeline,
} from '../services/intelligenceService';
import { KpiCard } from '../components/ui/KpiCard';
import { LoadingState, ErrorState } from '../components/ui/States';

const SAMPLE_CSV = `stationId,timestamp,value,discharge_lps
DWLR-NGP-01,2026-12-17T00:00:00Z,12.40,1.8
DWLR-NGP-01,2026-12-17T06:00:00Z,12.45,1.7
DWLR-NGP-01,2026-12-17T12:00:00Z,12.52,1.9
DWLR-NGP-01,2026-12-17T18:00:00Z,12.48,1.8
DWLR-NGP-01,2026-12-18T00:00:00Z,48.90,0.0`;

export function DataQualityControl() {
  const { accessToken, stations, can } = useJalrakshakData();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [globalDq, setGlobalDq] = useState(null);
  const [anomalySummary, setAnomalySummary] = useState(null);
  const [selectedStationId, setSelectedStationId] = useState('');
  const effectiveStationId = selectedStationId || stations[0]?.id || '';
  const [stationQc, setStationQc] = useState(null);
  const [stationLoading, setStationLoading] = useState(false);
  const [bucketTab, setBucketTab] = useState('flagged');

  const [runningQc, setRunningQc] = useState(false);
  const [qcRunMsg, setQcRunMsg] = useState('');

  // Batch CSV ingestion state
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [sourceType, setSourceType] = useState('UPLOADED_DATASET');
  const [convention, setConvention] = useState('depth_bgl_m');
  const [persistValid, setPersistValid] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [ingestResult, setIngestResult] = useState(null);

  const loadOverview = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const [dq, anom] = await Promise.all([
        fetchGlobalDataQuality(accessToken),
        fetchDistrictAnomalies(accessToken, 15),
      ]);
      setGlobalDq(dq);
      setAnomalySummary(anom);
    } catch (err) {
      setError(err?.response?.data?.message || err.message || 'Failed to load Data Quality report.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    Promise.all([
      fetchGlobalDataQuality(accessToken),
      fetchDistrictAnomalies(accessToken, 15),
    ])
      .then(([dq, anom]) => {
        if (!active) return;
        setGlobalDq(dq);
        setAnomalySummary(anom);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.response?.data?.message || err.message || 'Failed to load Data Quality report.');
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
        return fetchStationSensorQuality(effectiveStationId, accessToken);
      })
      .then((res) => {
        if (!cancelled) setStationQc(res);
      })
      .catch(() => {
        if (!cancelled) setStationQc(null);
      })
      .finally(() => {
        if (!cancelled) setStationLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, effectiveStationId]);

  const handleRunSmartQc = async () => {
    setRunningQc(true);
    setQcRunMsg('');
    try {
      const res = await runSmartQcPipeline(accessToken, 30);
      setQcRunMsg(
        `Smart QC completed across ${res.evaluatedCount} stations; persisted ${res.persistedFlagsCount} flags to Supabase.`
      );
      await loadOverview();
    } catch (err) {
      setQcRunMsg(`Error: ${err?.response?.data?.message || err.message}`);
    } finally {
      setRunningQc(false);
    }
  };

  const handleCsvFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
    };
    reader.readAsText(file);
  };

  const handleBatchIngest = async (e) => {
    e.preventDefault();
    setIngesting(true);
    setIngestResult(null);
    try {
      const res = await ingestTelemetryBatch(
        {
          csvText,
          sourceType,
          sourceName: sourceType === 'SIMULATED_DEMO' ? 'Demo QC Replay' : 'Manual CSV Upload',
          measurementConvention: convention,
          persistValidToSupabase: persistValid,
        },
        accessToken
      );
      setIngestResult(res.ingestion);
      await loadOverview();
    } catch (err) {
      setIngestResult({ error: err?.response?.data?.message || err.message });
    } finally {
      setIngesting(false);
    }
  };

  if (loading) return <LoadingState message="Running Smart Data Quality Control summary..." />;
  if (error) return <ErrorState message={error} onRetry={loadOverview} />;

  const sq = stationQc?.sensorQuality;
  const bucketRows = sq?.buckets?.[bucketTab] || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        className="jr-panel"
        style={{
          padding: '14px 18px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>Module 1 — Smart Data Validation & Quality Control</h2>
          <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
            Rolling Median/MAD, IQR, 6-hour DWLR cadence validation, flatline/drift detection, and raw record preservation
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="jr-btn" onClick={loadOverview}>
            <RefreshCw size={14} /> Refresh
          </button>
          {can(PERMISSIONS.TELEMETRY_WRITE) && (
            <button
              type="button"
              className="jr-btn primary"
              onClick={handleRunSmartQc}
              disabled={runningQc}
            >
              <Database size={14} /> {runningQc ? 'Running Smart QC...' : 'Run Smart QC & Persist Flags'}
            </button>
          )}
        </div>
      </div>

      {qcRunMsg && (
        <div className="jr-panel" style={{ padding: '10px 14px', fontSize: 13, borderLeft: '4px solid var(--accent-primary)' }}>
          {qcRunMsg}
        </div>
      )}

      {/* Global QC KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        <KpiCard
          label="Stations Evaluated"
          value={anomalySummary?.evaluatedCount ?? globalDq?.stationCount ?? 0}
          description="Smart QC pipeline active"
          icon={CheckCircle2}
        />
        <KpiCard
          label="Sensor Faults Detected"
          value={anomalySummary?.classificationCounts?.SENSOR_FAILURE ?? 0}
          description="Blocked from depletion alerts"
          icon={ShieldAlert}
        />
        <KpiCard
          label="Persisted QC Flags"
          value={globalDq?.persistedFlags?.length ?? 0}
          description="Stored in public.data_quality_flags"
          icon={AlertTriangle}
        />
        <KpiCard
          label="Unconfirmed Datum"
          value={anomalySummary?.classificationCounts?.UNCONFIRMED ?? 0}
          description="Directional claims safely gated"
          icon={Database}
        />
      </div>

      {/* Station-Level QC Inspector with Raw / Validated / Flagged / Rejected separation */}
      <div className="jr-panel" style={{ padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15 }}>Station-Level Quality Report & Record Buckets</h3>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
              Raw observations are never deleted; unreliable records are separated before forecasting.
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

        {stationLoading ? (
          <LoadingState message="Evaluating station sensor quality..." />
        ) : sq ? (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 14 }}>
              <div className="jr-panel" style={{ padding: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Quality Score</div>
                <div style={{ fontSize: 20, fontWeight: 700 }}>{sq.qualityScorePct}%</div>
              </div>
              <div className="jr-panel" style={{ padding: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>6h Cadence Compliance</div>
                <div style={{ fontSize: 20, fontWeight: 700 }}>
                  {sq.cadenceSummary?.sixHourCompliancePct !== null && sq.cadenceSummary?.sixHourCompliancePct !== undefined
                    ? `${sq.cadenceSummary.sixHourCompliancePct}%`
                    : 'N/A'}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  Median interval: {sq.baselineIntervalHours}h
                </div>
              </div>
              <div className="jr-panel" style={{ padding: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Staleness Status</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: sq.staleness?.isStale ? '#f87171' : '#4ade80' }}>
                  {sq.staleness?.isStale ? `STALE (${sq.staleness.stalenessHours}h)` : 'FRESH'}
                </div>
              </div>
              <div className="jr-panel" style={{ padding: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Condition Classification</div>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{stationQc.conditionAssessment?.classification}</div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              {[
                ['raw', `Raw (${sq.bucketCounts?.raw ?? sq.counts?.total ?? 0})`],
                ['validated', `Validated (${sq.bucketCounts?.validated ?? 0})`],
                ['flagged', `Flagged / Suspect (${sq.bucketCounts?.flagged ?? 0})`],
                ['rejected', `Rejected / Invalid (${sq.bucketCounts?.rejected ?? 0})`],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`jr-btn ${bucketTab === key ? 'primary' : ''}`}
                  onClick={() => setBucketTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={{ overflowX: 'auto', maxHeight: 280 }}>
              <table className="jr-table">
                <thead>
                  <tr>
                    <th>Timestamp (UTC)</th>
                    <th>Raw Value</th>
                    <th>QC Status</th>
                    <th>Flags</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {bucketRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                        No records in the '{bucketTab}' bucket for this station.
                      </td>
                    </tr>
                  ) : (
                    bucketRows.slice(-40).reverse().map((r, idx) => (
                      <tr key={`${r.timestampUtc || idx}-${idx}`}>
                        <td>{r.timestampUtc || r.rawTimestamp || 'MISSING'}</td>
                        <td>{String(r.rawValue ?? 'null')}</td>
                        <td><strong>{r.status}</strong></td>
                        <td>{(r.flags || []).join(', ') || 'None'}</td>
                        <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {(r.reasons || []).join(' • ') || 'Passed all QC checks'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Select a station to inspect its Smart QC buckets.</p>
        )}
      </div>

      {/* DWLR CSV / Batch Ingestion Interface */}
      {can(PERMISSIONS.TELEMETRY_WRITE) && (
        <div className="jr-panel" style={{ padding: 18 }}>
          <h3 style={{ margin: '0 0 6px', fontSize: 15 }}>
            <Upload size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            DWLR Batch CSV Ingestion & Pre-Forecast QC Screening
          </h3>
          <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--text-secondary)' }}>
            Upload a <code>.csv</code> file or paste rows with <code>stationId,timestamp,value,discharge_lps</code>. Simulated/Demo batches are never written to live station_readings.
          </p>
          <form onSubmit={handleBatchIngest} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="file"
                accept=".csv,.txt"
                className="jr-input"
                onChange={handleCsvFileUpload}
              />
              <select className="jr-select" value={sourceType} onChange={(e) => setSourceType(e.target.value)}>
                <option value="UPLOADED_DATASET">UPLOADED_DATASET (Verified CSV)</option>
                <option value="HISTORICAL_DATASET">HISTORICAL_DATASET (Archive)</option>
                <option value="SIMULATED_DEMO">SIMULATED_DEMO (Sandboxed — No Live DB Write)</option>
              </select>
              <select className="jr-select" value={convention} onChange={(e) => setConvention(e.target.value)}>
                <option value="depth_bgl_m">depth_bgl_m (Depth below ground level)</option>
                <option value="piezometric_head_msl_m">piezometric_head_msl_m (Head MSL)</option>
                <option value="signed_raw_telemetry_m">signed_raw_telemetry_m</option>
                <option value="unconfirmed_convention">unconfirmed_convention</option>
              </select>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={persistValid}
                  onChange={(e) => setPersistValid(e.target.checked)}
                  disabled={sourceType === 'SIMULATED_DEMO'}
                />
                Persist Validated Rows & QC Flags to Supabase
              </label>
            </div>
            <textarea
              className="jr-input"
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              style={{ fontFamily: 'monospace', fontSize: 12 }}
            />
            <div>
              <button type="submit" className="jr-btn primary" disabled={ingesting}>
                {ingesting ? 'Validating Batch...' : 'Validate & Ingest CSV Batch'}
              </button>
            </div>
          </form>

          {ingestResult && (
            <div className="jr-panel" style={{ marginTop: 12, padding: 12, fontSize: 12 }}>
              {ingestResult.error ? (
                <span style={{ color: '#f87171' }}>{ingestResult.error}</span>
              ) : (
                <div>
                  <strong>Run {ingestResult.runId}</strong> ({ingestResult.persistenceStatus}) — Received:{' '}
                  {ingestResult.totalRowsReceived}, Accepted: {ingestResult.totalAccepted}, Suspect/Flagged:{' '}
                  {ingestResult.totalSuspect}, Invalid: {ingestResult.totalInvalid}, Duplicates:{' '}
                  {ingestResult.totalDuplicates}, Persisted Rows: {ingestResult.persistedRows}, Persisted QC Flags:{' '}
                  {ingestResult.qcFlagsPersisted || 0}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Persisted QC Flags Table */}
      <div className="jr-panel" style={{ padding: 18 }}>
        <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>Persisted Data Quality Flags (Supabase)</h3>
        <div style={{ overflowX: 'auto', maxHeight: 260 }}>
          <table className="jr-table">
            <thead>
              <tr>
                <th>Station</th>
                <th>Flag Type</th>
                <th>Severity</th>
                <th>Details</th>
                <th>Created At</th>
              </tr>
            </thead>
            <tbody>
              {(globalDq?.persistedFlags || []).length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                    No persisted flags yet. Click "Run Smart QC & Persist Flags" above to record current station QC flags.
                  </td>
                </tr>
              ) : (
                globalDq.persistedFlags.slice(0, 40).map((f) => (
                  <tr key={f.id}>
                    <td><strong>{f.station_id}</strong></td>
                    <td>{f.flag_type}</td>
                    <td>{f.severity}</td>
                    <td style={{ fontSize: 12 }}>{f.details}</td>
                    <td style={{ fontSize: 12 }}>{f.created_at ? new Date(f.created_at).toLocaleString() : '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

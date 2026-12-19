import { useState, useEffect, useCallback } from 'react';
import { MapPin, Send, CheckCircle2, AlertTriangle, Compass } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { PERMISSIONS } from '../config/rbac';
import {
  fetchFieldReports,
  submitFieldReport,
  reviewFieldReport,
} from '../services/governanceService';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState, EmptyState } from '../components/ui/States';
import { formatDateTime } from '../utils/groundwaterUtils';

export function FieldReports() {
  const { session, stations, alerts, decisions, can } = useJalrakshakData();
  const canSubmit = can(PERMISSIONS.FIELD_REPORTS_SUBMIT);
  const canReview = can(PERMISSIONS.FIELD_REPORTS_REVIEW);

  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    stationId: '',
    alertId: '',
    decisionId: '',
    reportType: 'Inspection',
    observedCondition: '',
    observedLevelM: '',
    measurementConvention: 'depth_bgl_m',
    latitude: '',
    longitude: '',
    locationSource: 'manual',
    photoBase64: null,
    photoFileName: null,
    photoContentType: null,
  });

  const loadReports = useCallback(async () => {
    if (!session?.access_token) return;
    try {
      const res = await fetchFieldReports(session.access_token);
      setReports(res.reports || []);
      setMigrationRequired(Boolean(res.migrationRequired));
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Failed to load field reports.',
      });
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    if (!session?.access_token) return undefined;
    let active = true;
    fetchFieldReports(session.access_token)
      .then((res) => {
        if (!active) return;
        setReports(res.reports || []);
        setMigrationRequired(Boolean(res.migrationRequired));
      })
      .catch((err) => {
        if (!active) return;
        if (err?.response?.data?.code === 'MIGRATION_REQUIRED') {
          setMigrationRequired(true);
          setReports([]);
          return;
        }
        setFeedback({
          type: 'error',
          text: err?.response?.data?.message || err.message || 'Failed to load field reports.',
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session]);

  function captureGps() {
    if (!navigator.geolocation) {
      setFeedback({ type: 'error', text: 'Browser geolocation is unavailable.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((f) => ({
          ...f,
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
          locationSource: 'gps',
        }));
        setFeedback({ type: 'success', text: 'GPS coordinates captured from device.' });
      },
      () => {
        setFeedback({ type: 'error', text: 'Unable to acquire GPS coordinates. Enter manually or select a station.' });
      }
    );
  }

  function handlePhotoFile(e) {
    const file = e.target.files?.[0];
    if (!file) {
      setForm((f) => ({ ...f, photoBase64: null, photoFileName: null, photoContentType: null }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm((f) => ({
        ...f,
        photoBase64: String(reader.result || ''),
        photoFileName: file.name,
        photoContentType: file.type || 'image/jpeg',
      }));
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.stationId || !form.observedCondition.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      await submitFieldReport(
        {
          ...form,
          alertId: form.alertId || null,
          decisionId: form.decisionId || null,
        },
        session.access_token
      );
      setFeedback({ type: 'success', text: 'Geo-tagged field report submitted successfully.' });
      setForm({
        stationId: '',
        alertId: '',
        decisionId: '',
        reportType: 'Inspection',
        observedCondition: '',
        observedLevelM: '',
        measurementConvention: 'depth_bgl_m',
        latitude: '',
        longitude: '',
        locationSource: 'manual',
        photoBase64: null,
        photoFileName: null,
        photoContentType: null,
      });
      await loadReports();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Submission failed.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleReview(reportId, status) {
    setBusy(true);
    setFeedback(null);
    try {
      await reviewFieldReport(
        reportId,
        { status, reviewRemarks: `Marked as ${status} via Field Reports Console.` },
        session.access_token
      );
      setFeedback({ type: 'success', text: `Report ${reportId} updated to ${status}.` });
      await loadReports();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Review update failed.',
      });
    } finally {
      setBusy(false);
    }
  }

  if (loading && reports.length === 0) return <LoadingState message="Loading field reports..." />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {migrationRequired && (
        <div
          className="jr-panel"
          style={{
            padding: '12px 16px',
            borderLeft: '4px solid var(--status-moderate)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: 12.5,
          }}
        >
          <AlertTriangle size={16} color="var(--status-moderate)" />
          <span>
            Database migration pending: run <code>backend/supabase/foundation_migration.sql</code> in Supabase SQL Editor to persist field reports.
          </span>
        </div>
      )}

      {feedback && (
        <div
          className="jr-panel"
          style={{
            padding: '10px 14px',
            borderLeft: `4px solid ${feedback.type === 'error' ? 'var(--status-critical)' : 'var(--status-safe)'}`,
            fontSize: 12.5,
          }}
        >
          {feedback.text}
        </div>
      )}

      {canSubmit && (
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h1 style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
                <MapPin size={16} color="var(--accent-primary)" />
                Submit Geo-Tagged Field Report
              </h1>
              <p className="jr-panel-subtitle">
                Record ground-truth piezometer inspections, sensor maintenance, or extraction audits
              </p>
            </div>
            <button type="button" className="jr-btn sm" onClick={captureGps}>
              <Compass size={13} /> Capture GPS
            </button>
          </div>

          <form onSubmit={handleSubmit} className="jr-panel-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Monitoring Station *</span>
              <select
                className="jr-select"
                required
                value={form.stationId}
                onChange={(e) => {
                  const st = stations.find((s) => s.id === e.target.value);
                  setForm((f) => ({
                    ...f,
                    stationId: e.target.value,
                    latitude: st ? String(st.lat) : f.latitude,
                    longitude: st ? String(st.lng) : f.longitude,
                  }));
                }}
              >
                <option value="">Select assigned station...</option>
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} — {s.name} ({s.tehsil})
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Report Type</span>
              <select
                className="jr-select"
                value={form.reportType}
                onChange={(e) => setForm((f) => ({ ...f, reportType: e.target.value }))}
              >
                <option value="Inspection">Inspection</option>
                <option value="Sensor Maintenance">Sensor Maintenance</option>
                <option value="Extraction Audit">Extraction Audit</option>
                <option value="Recharge Verification">Recharge Verification</option>
                <option value="Emergency Incident">Emergency Incident</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Linked Crisis Alert (optional)</span>
              <select
                className="jr-select"
                value={form.alertId}
                onChange={(e) => setForm((f) => ({ ...f, alertId: e.target.value }))}
              >
                <option value="">None</option>
                {(alerts || []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.id} — {a.stationName || a.station_name} ({a.severity})
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Linked Decision (optional)</span>
              <select
                className="jr-select"
                value={form.decisionId}
                onChange={(e) => setForm((f) => ({ ...f, decisionId: e.target.value }))}
              >
                <option value="">None</option>
                {(decisions || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.id} — {d.affectedLocation || d.affected_location} ({d.status})
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Field Photo Evidence (optional)</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="jr-input"
                onChange={handlePhotoFile}
              />
              {form.photoFileName && (
                <span style={{ fontSize: 11, color: 'var(--status-safe)' }}>
                  Attached: {form.photoFileName}
                </span>
              )}
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Observed Water Level (m, optional)</span>
              <input
                type="number"
                step="0.01"
                className="jr-input"
                placeholder="e.g. 16.40"
                value={form.observedLevelM}
                onChange={(e) => setForm((f) => ({ ...f, observedLevelM: e.target.value }))}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Measurement Convention</span>
              <select
                className="jr-select"
                value={form.measurementConvention}
                onChange={(e) => setForm((f) => ({ ...f, measurementConvention: e.target.value }))}
              >
                <option value="depth_bgl_m">Depth Below Ground Level (m bgl)</option>
                <option value="piezometric_head_msl_m">Piezometric Head (m MSL)</option>
                <option value="unconfirmed_convention">Unconfirmed Convention</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Latitude</span>
              <input
                type="number"
                step="0.000001"
                className="jr-input"
                placeholder="21.1458"
                value={form.latitude}
                onChange={(e) => setForm((f) => ({ ...f, latitude: e.target.value }))}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Longitude</span>
              <input
                type="number"
                step="0.000001"
                className="jr-input"
                placeholder="79.0882"
                value={form.longitude}
                onChange={(e) => setForm((f) => ({ ...f, longitude: e.target.value }))}
              />
            </label>

            <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Field Observation & Evidence Notes *</span>
              <textarea
                rows={3}
                required
                className="jr-input"
                placeholder="Describe borewell condition, DWLR sensor status, pumping activity, or recharge observations..."
                value={form.observedCondition}
                onChange={(e) => setForm((f) => ({ ...f, observedCondition: e.target.value }))}
              />
            </label>

            <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="jr-btn primary" disabled={busy || migrationRequired}>
                <Send size={14} /> {busy ? 'Submitting...' : 'Submit Field Report'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h2 style={{ fontSize: 15, fontWeight: 700 }}>Field Report Submissions ({reports.length})</h2>
            <p className="jr-panel-subtitle">Traceable ground-truth reports linked to Nagpur DWLR stations</p>
          </div>
        </div>

        <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {reports.length === 0 ? (
            <EmptyState
              title="No field reports submitted yet"
              description="Submitted geo-tagged inspections and maintenance reports will appear here."
            />
          ) : (
            reports.map((rep) => (
              <div key={rep.id} className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>{rep.id}</span>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{rep.station_name}</span>
                    <span className="jr-badge info">{rep.report_type}</span>
                  </div>
                  <StatusBadge
                    status={rep.status === 'Verified' ? 'safe' : rep.status === 'Requires Follow-up' ? 'critical' : 'moderate'}
                    label={rep.status}
                  />
                </div>

                <p style={{ fontSize: 12.5, color: 'var(--text-primary)', margin: 0 }}>{rep.observed_condition}</p>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 11.5, color: 'var(--text-muted)' }}>
                  <span>Officer: {rep.officer_name}</span>
                  <span>Station: {rep.station_id} ({rep.tehsil || 'Nagpur'})</span>
                  {rep.observed_level_m !== null && (
                    <span>Observed Level: {rep.observed_level_m} m ({rep.measurement_convention})</span>
                  )}
                  {rep.latitude && rep.longitude && (
                    <span>GPS: {Number(rep.latitude).toFixed(4)}, {Number(rep.longitude).toFixed(4)}</span>
                  )}
                  <span>Submitted: {formatDateTime(rep.created_at)}</span>
                </div>

                {canReview && rep.status !== 'Verified' && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                    <button
                      className="jr-btn sm primary"
                      disabled={busy}
                      onClick={() => handleReview(rep.id, 'Verified')}
                    >
                      <CheckCircle2 size={13} /> Verify Report
                    </button>
                    <button
                      className="jr-btn sm"
                      disabled={busy}
                      onClick={() => handleReview(rep.id, 'Requires Follow-up')}
                    >
                      Request Follow-up
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

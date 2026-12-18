import { useState, useEffect, useCallback } from 'react';
import { Landmark, FilePlus2, AlertTriangle, ShieldAlert, ClipboardCheck } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { PERMISSIONS } from '../config/rbac';
import {
  fetchPolicySummary,
  fetchPolicyDocuments,
  createPolicyDocument,
} from '../services/governanceService';
import { KpiCard } from '../components/ui/KpiCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState, EmptyState } from '../components/ui/States';
import { formatDateTime } from '../utils/groundwaterUtils';

export function PolicyBriefs() {
  const { session, can } = useJalrakshakData();
  const canManagePolicy = can(PERMISSIONS.POLICY_MANAGE);

  const [summaryData, setSummaryData] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [form, setForm] = useState({
    title: '',
    category: 'Advisory',
    summary: '',
    content: '',
    status: 'Active',
  });

  const loadData = useCallback(async () => {
    if (!session?.access_token) return;
    try {
      const [sumRes, docRes] = await Promise.all([
        fetchPolicySummary(session.access_token),
        fetchPolicyDocuments(session.access_token),
      ]);
      setSummaryData(sumRes);
      setDocuments(docRes.documents || []);
      setMigrationRequired(Boolean(docRes.migrationRequired));
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Failed to load policy data.',
      });
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    if (!session?.access_token) return undefined;
    let active = true;
    Promise.all([
      fetchPolicySummary(session.access_token),
      fetchPolicyDocuments(session.access_token).catch((err) => {
        if (err?.response?.data?.code === 'MIGRATION_REQUIRED') {
          return { documents: [], migrationRequired: true };
        }
        throw err;
      }),
    ])
      .then(([sumRes, docRes]) => {
        if (!active) return;
        setSummaryData(sumRes);
        setDocuments(docRes.documents || []);
        setMigrationRequired(Boolean(docRes.migrationRequired));
      })
      .catch((err) => {
        if (!active) return;
        setFeedback({
          type: 'error',
          text: err?.response?.data?.message || err.message || 'Failed to load policy data.',
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session]);

  async function handleCreatePolicy(e) {
    e.preventDefault();
    if (!form.title.trim() || !form.summary.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      await createPolicyDocument(form, session.access_token);
      setFeedback({ type: 'success', text: 'Policy brief published successfully.' });
      setForm({ title: '', category: 'Advisory', summary: '', content: '', status: 'Active' });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Failed to publish policy brief.',
      });
    } finally {
      setBusy(false);
    }
  }

  if (loading && !summaryData) return <LoadingState message="Loading regional policy summary..." />;

  const metrics = summaryData?.regionalMetrics || {};
  const tehsilSummary = summaryData?.tehsilSummary || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14 }}>
        <KpiCard
          label="Critical Stations"
          value={metrics.criticalStations ?? 0}
          icon={ShieldAlert}
          accent="critical"
          description={`Out of ${metrics.totalStations ?? 0} Nagpur stations`}
        />
        <KpiCard
          label="Active Crisis Alerts"
          value={metrics.activeAlerts ?? 0}
          icon={AlertTriangle}
          accent="moderate"
          description={`${metrics.criticalAlerts ?? 0} critical open alerts`}
        />
        <KpiCard
          label="Pending Approvals"
          value={metrics.pendingReviewInterventions ?? 0}
          icon={ClipboardCheck}
          accent="cyan"
          description="Interventions awaiting policy sign-off"
        />
        <KpiCard
          label="Closed Interventions"
          value={metrics.closedInterventions ?? 0}
          icon={Landmark}
          accent="safe"
          description={`${metrics.activeInterventions ?? 0} currently in execution`}
        />
      </div>

      {migrationRequired && (
        <div className="jr-panel" style={{ padding: '12px 16px', borderLeft: '4px solid var(--status-moderate)', fontSize: 12.5 }}>
          Database migration pending: run <code>backend/supabase/foundation_migration.sql</code> in Supabase SQL Editor to store policy documents.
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

      {/* Tehsil Regional Summary Table */}
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h1 style={{ fontSize: 16, fontWeight: 700 }}>Nagpur Regional Tehsil Summary</h1>
            <p className="jr-panel-subtitle">Aggregated station stress distribution for policy prioritization</p>
          </div>
        </div>
        <div className="jr-panel-body" style={{ overflowX: 'auto' }}>
          <table className="jr-table">
            <thead>
              <tr>
                <th>Tehsil</th>
                <th>Total Stations</th>
                <th>Critical</th>
                <th>Moderate</th>
                <th>Safe</th>
                <th>Avg Depth (m)</th>
              </tr>
            </thead>
            <tbody>
              {tehsilSummary.slice(0, 15).map((row) => (
                <tr key={row.tehsil}>
                  <td style={{ fontWeight: 600 }}>{row.tehsil}</td>
                  <td className="mono">{row.totalStations}</td>
                  <td className="mono" style={{ color: row.critical > 0 ? 'var(--status-critical)' : undefined }}>{row.critical}</td>
                  <td className="mono">{row.moderate}</td>
                  <td className="mono">{row.safe}</td>
                  <td className="mono">{row.avgLevelM} m</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Publish Policy Brief */}
      {canManagePolicy && (
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h2 style={{ fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
                <FilePlus2 size={15} color="var(--accent-primary)" />
                Publish Groundwater Policy Directive
              </h2>
              <p className="jr-panel-subtitle">Issue official extraction regulations, recharge mandates, or crisis briefs</p>
            </div>
          </div>

          <form onSubmit={handleCreatePolicy} className="jr-panel-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Document Title *</span>
              <input
                type="text"
                required
                className="jr-input"
                placeholder="e.g. Hingna Industrial Extraction Cap Order"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Category</span>
              <select
                className="jr-select"
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              >
                <option value="Advisory">Advisory</option>
                <option value="Extraction Regulation">Extraction Regulation</option>
                <option value="Recharge Mandate">Recharge Mandate</option>
                <option value="Crisis Brief">Crisis Brief</option>
                <option value="Research Note">Research Note</option>
              </select>
            </label>

            <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Executive Summary *</span>
              <textarea
                rows={2}
                required
                className="jr-input"
                placeholder="Concise summary of the directive and intended regional groundwater impact..."
                value={form.summary}
                onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))}
              />
            </label>

            <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="jr-btn primary" disabled={busy || migrationRequired}>
                {busy ? 'Publishing...' : 'Publish Policy Directive'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Policy Documents List */}
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h2 style={{ fontSize: 15, fontWeight: 700 }}>Published Policy Documents ({documents.length})</h2>
          </div>
        </div>
        <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {documents.length === 0 ? (
            <EmptyState title="No policy documents published yet" description="Official groundwater advisories and regulations will appear here." />
          ) : (
            documents.map((doc) => (
              <div key={doc.id} className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="mono" style={{ fontSize: 11.5, fontWeight: 700 }}>{doc.id}</span>
                    <strong style={{ fontSize: 13.5 }}>{doc.title}</strong>
                    <span className="jr-badge info">{doc.category}</span>
                  </div>
                  <StatusBadge status={doc.status === 'Active' ? 'safe' : 'moderate'} label={doc.status} />
                </div>
                <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>{doc.summary}</p>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Author: {doc.author_name || 'Policy Cell'} · Effective: {doc.effective_date || '—'} · Created: {formatDateTime(doc.created_at)}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

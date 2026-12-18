import { useState, useMemo } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  PlayCircle,
  Eye,
  Plus,
  Upload,
  RotateCcw,
  FileText,
  History,
  Users,
  Clock,
  AlertTriangle,
  MapPin,
} from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { PERMISSIONS, ROLES } from '../config/rbac';
import { getFreshEvidenceUrl } from '../services/decisionService';
import { StatusBadge } from '../components/ui/StatusBadge';
import { KpiCard } from '../components/ui/KpiCard';
import { LoadingState, ErrorState } from '../components/ui/States';

function officerMatchesAction(officer, action, stationMap) {
  const st = stationMap.get(action.stationId);
  const tehsil = String(st?.tehsil || '').trim().toLowerCase();
  const loc = String(action.affectedLocation || '').trim().toLowerCase();
  return (officer.jurisdictions || []).some((j) => {
    if (j.station_id && j.station_id === action.stationId) return true;
    const area = String(j.area_name || '').trim().toLowerCase();
    return area && (area === tehsil || loc.includes(area));
  });
}

export function DecisionSupport() {
  const {
    loading,
    error,
    refreshData,
    session,
    stations,
    allStations,
    decisions,
    officers,
    actionSummary,
    performAction,
    uploadEvidence,
    addDecisionDirective,
    openStationDrawer,
    userRole,
    officerProfile,
    can,
  } = useJalrakshakData();

  const isSuperAdmin =
    can(PERMISSIONS.INTERVENTIONS_APPROVE) || can(PERMISSIONS.INTERVENTIONS_ASSIGN);
  const isAdmin =
    userRole === ROLES.ADMIN || userRole === ROLES.FIELD_OFFICER;

  // Filters
  const [statusFilter, setStatusFilter] = useState('all');
  const [officerFilter, setOfficerFilter] = useState('all');
  const [urgencyFilter, setUrgencyFilter] = useState('all');
  const [locationQuery, setLocationQuery] = useState('');

  // Per-card UI state
  const [feedback, setFeedback] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [selectedOfficerMap, setSelectedOfficerMap] = useState({});
  const [progressMap, setProgressMap] = useState({});
  const [remarksMap, setRemarksMap] = useState({});
  const [completionReportMap, setCompletionReportMap] = useState({});
  const [verificationRemarksMap, setVerificationRemarksMap] = useState({});
  const [openLogsId, setOpenLogsId] = useState(null);

  // Super Admin new directive form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newDirective, setNewDirective] = useState({
    stationId: '',
    affectedLocation: '',
    priority: 'P1 — Immediate',
    urgency: 'Within 48 Hours',
    detectedCondition: '',
    recommendedAction: '',
    assignedOfficerId: '',
  });

  const stationMap = useMemo(
    () => new Map((allStations.length ? allStations : stations).map((s) => [s.id, s])),
    [allStations, stations]
  );

  const activeOfficers = useMemo(
    () =>
      officers.filter(
        (o) =>
          (o.role === ROLES.ADMIN || o.role === ROLES.FIELD_OFFICER) &&
          o.status === 'Active'
      ),
    [officers]
  );

  const filtered = useMemo(() => {
    const q = locationQuery.trim().toLowerCase();
    return decisions.filter((d) => {
      if (statusFilter !== 'all' && d.status.toLowerCase() !== statusFilter) return false;
      if (officerFilter !== 'all' && d.assignedOfficerId !== officerFilter) return false;
      if (urgencyFilter !== 'all' && !d.priority.toLowerCase().startsWith(urgencyFilter)) {
        return false;
      }
      if (
        q &&
        !String(d.affectedLocation || '').toLowerCase().includes(q) &&
        !String(d.stationId || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [decisions, statusFilter, officerFilter, urgencyFilter, locationQuery]);

  async function runWorkflow(actionId, payload, successMsg) {
    setBusyId(actionId);
    setFeedback(null);
    try {
      await performAction(actionId, payload);
      setFeedback({ type: 'success', text: successMsg });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Operation failed.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleFileUpload(actionId, file) {
    if (!file) return;
    setBusyId(actionId);
    setFeedback(null);
    try {
      await uploadEvidence(actionId, file);
      setFeedback({
        type: 'success',
        text: `Evidence '${file.name}' uploaded securely to Supabase Storage.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Evidence upload failed.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleOpenEvidence(actionId, ev) {
    try {
      const url = await getFreshEvidenceUrl(actionId, ev.path, session.access_token);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Could not open evidence file.',
      });
    }
  }

  async function handleCreateDirective(e) {
    e.preventDefault();
    setBusyId('NEW');
    setFeedback(null);
    try {
      const created = await addDecisionDirective(newDirective);
      setFeedback({
        type: 'success',
        text: `Directive ${created.id} issued and saved to Supabase.`,
      });
      setShowNewForm(false);
      setNewDirective({
        stationId: '',
        affectedLocation: '',
        priority: 'P1 — Immediate',
        urgency: 'Within 48 Hours',
        detectedCondition: '',
        recommendedAction: '',
        assignedOfficerId: '',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Failed to issue directive.',
      });
    } finally {
      setBusyId(null);
    }
  }

  if (loading && decisions.length === 0) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={refreshData} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Super Admin Governance Overview */}
      {isSuperAdmin && actionSummary && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
            gap: 12,
          }}
        >
          <KpiCard
            label="Registered Officers"
            value={actionSummary.totalOfficers}
            icon={Users}
            accent="cyan"
            description={`${actionSummary.activeOfficers} active`}
          />
          <KpiCard
            label="Assigned Actions"
            value={actionSummary.totalAssigned}
            icon={MapPin}
            accent="cyan"
            description={`of ${actionSummary.totalActions} total`}
          />
          <KpiCard
            label="Pending Approvals"
            value={actionSummary.pendingApprovals}
            icon={Clock}
            accent="moderate"
            description="Awaiting Super Admin review"
          />
          <KpiCard
            label="In Execution"
            value={actionSummary.inExecution}
            icon={PlayCircle}
            accent="cyan"
            description={`${actionSummary.awaitingVerification} awaiting verification`}
          />
          <KpiCard
            label="Overdue Actions"
            value={actionSummary.overdueActions}
            icon={AlertTriangle}
            accent="critical"
            description="Past target deadline"
          />
          <KpiCard
            label="Verified & Closed"
            value={actionSummary.completedVerified}
            icon={CheckCircle2}
            accent="safe"
            description="Completed & verified"
          />
        </div>
      )}

      {/* Super Admin New Directive Form */}
      {isSuperAdmin && showNewForm && (
        <form className="jr-panel" onSubmit={handleCreateDirective}>
          <div className="jr-panel-header">
            <div className="jr-panel-title">Issue New Official Directive (Super Admin)</div>
          </div>
          <div
            className="jr-panel-body"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 12,
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span>Station</span>
              <select
                required
                className="jr-select"
                value={newDirective.stationId}
                onChange={(e) => {
                  const st = stationMap.get(e.target.value);
                  setNewDirective((prev) => ({
                    ...prev,
                    stationId: e.target.value,
                    affectedLocation: st ? `${st.name} (${st.tehsil})` : prev.affectedLocation,
                  }));
                }}
              >
                <option value="">Select DWLR Station...</option>
                {(allStations.length ? allStations : stations).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} — {s.name} ({s.tehsil})
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span>Affected Location</span>
              <input
                required
                className="jr-input"
                value={newDirective.affectedLocation}
                onChange={(e) =>
                  setNewDirective((prev) => ({ ...prev, affectedLocation: e.target.value }))
                }
                placeholder="e.g. Hingna MIDC Sector C"
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span>Priority</span>
              <select
                className="jr-select"
                value={newDirective.priority}
                onChange={(e) =>
                  setNewDirective((prev) => ({ ...prev, priority: e.target.value }))
                }
              >
                <option value="P1 — Immediate">P1 — Immediate</option>
                <option value="P2 — High">P2 — High</option>
                <option value="P3 — Preventive">P3 — Preventive</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span>Assign Directly to Active Officer</span>
              <select
                className="jr-select"
                value={newDirective.assignedOfficerId}
                onChange={(e) =>
                  setNewDirective((prev) => ({ ...prev, assignedOfficerId: e.target.value }))
                }
              >
                <option value="">Leave Approved (Unassigned)</option>
                {activeOfficers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.full_name} ({(o.jurisdictions || []).map((j) => j.area_name).join(', ') || 'General'})
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, gridColumn: '1 / -1' }}>
              <span>Detected Condition</span>
              <input
                required
                className="jr-input"
                value={newDirective.detectedCondition}
                onChange={(e) =>
                  setNewDirective((prev) => ({ ...prev, detectedCondition: e.target.value }))
                }
                placeholder="Describe groundwater threshold breach or drawdown condition"
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, gridColumn: '1 / -1' }}>
              <span>Recommended Intervention</span>
              <input
                required
                className="jr-input"
                value={newDirective.recommendedAction}
                onChange={(e) =>
                  setNewDirective((prev) => ({ ...prev, recommendedAction: e.target.value }))
                }
                placeholder="Describe required official action"
              />
            </label>

            <div>
              <button type="submit" className="jr-btn primary" disabled={busyId === 'NEW'}>
                {busyId === 'NEW' ? 'Publishing...' : 'Publish Directive'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Main Action Management Panel */}
      <div className="jr-decision-engine-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h1
              style={{
                fontSize: 16,
                fontWeight: 700,
                color: 'var(--accent-primary)',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <ShieldCheck size={17} />
              {isSuperAdmin
                ? 'Action Management & Officer Assignment'
                : `My Assigned Crisis Actions — ${officerProfile?.full_name || 'Officer'}`}
            </h1>
            <p className="jr-panel-subtitle">
              {isSuperAdmin
                ? 'Approve recommendations, assign active officers by jurisdiction, review completion reports, and close verified cases'
                : 'Acknowledge assignments, update field progress, upload evidence, and submit completion reports'}
            </p>
          </div>

          {isSuperAdmin && (
            <button
              className="jr-btn sm primary"
              onClick={() => setShowNewForm((v) => !v)}
            >
              <Plus size={13} /> {showNewForm ? 'Cancel' : 'Issue Directive'}
            </button>
          )}
        </div>

        {/* Filters Toolbar */}
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            gap: 10,
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          <input
            type="text"
            className="jr-input"
            style={{ maxWidth: 220 }}
            placeholder="Filter location or station ID..."
            value={locationQuery}
            onChange={(e) => setLocationQuery(e.target.value)}
          />

          <select
            className="jr-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            <option value="pending review">Pending Review</option>
            <option value="approved">Approved</option>
            <option value="assigned">Assigned</option>
            <option value="in execution">In Execution</option>
            <option value="completion submitted">Completion Submitted</option>
            <option value="returned for revision">Returned for Revision</option>
            <option value="verified and closed">Verified and Closed</option>
            <option value="dismissed">Dismissed</option>
          </select>

          <select
            className="jr-select"
            value={urgencyFilter}
            onChange={(e) => setUrgencyFilter(e.target.value)}
          >
            <option value="all">All Urgency Tiers</option>
            <option value="p1">P1 — Immediate</option>
            <option value="p2">P2 — High</option>
            <option value="p3">P3 — Preventive</option>
          </select>

          {isSuperAdmin && (
            <select
              className="jr-select"
              value={officerFilter}
              onChange={(e) => setOfficerFilter(e.target.value)}
            >
              <option value="all">All Officers</option>
              {activeOfficers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.full_name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {feedback && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 'var(--radius-md)',
                background:
                  feedback.type === 'error'
                    ? 'var(--status-critical-dim)'
                    : 'var(--status-safe-dim)',
                border: `1px solid ${
                  feedback.type === 'error'
                    ? 'var(--status-critical-border)'
                    : 'var(--status-safe-border)'
                }`,
                fontSize: 12.5,
              }}
            >
              {feedback.text}
            </div>
          )}

          {filtered.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
              {isAdmin
                ? 'No actions matching these filters are currently assigned to your account.'
                : 'No actions match the selected filters.'}
            </div>
          ) : (
            filtered.map((rec) => {
              const isBusy = busyId === rec.id;
              const currentOfficerSelection =
                selectedOfficerMap[rec.id] !== undefined
                  ? selectedOfficerMap[rec.id]
                  : rec.assignedOfficerId || '';

              // Sort officers with matching jurisdiction first
              const sortedOfficers = [...activeOfficers].sort((a, b) => {
                const aMatch = officerMatchesAction(a, rec, stationMap) ? 1 : 0;
                const bMatch = officerMatchesAction(b, rec, stationMap) ? 1 : 0;
                return bMatch - aMatch;
              });

              const progressVal =
                progressMap[rec.id] !== undefined ? progressMap[rec.id] : rec.progressPct;
              const remarksVal =
                remarksMap[rec.id] !== undefined ? remarksMap[rec.id] : rec.officerRemarks;
              const completionVal =
                completionReportMap[rec.id] !== undefined
                  ? completionReportMap[rec.id]
                  : rec.completionReport;
              const verifyRemarksVal = verificationRemarksMap[rec.id] || '';

              return (
                <div key={rec.id} className="jr-decision-card">
                  {/* Card Top Row */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span
                        className="mono"
                        style={{ fontSize: 11.5, color: 'var(--accent-primary)', fontWeight: 700 }}
                      >
                        {rec.id}
                      </span>
                      <StatusBadge status={rec.priority} label={rec.priority} />
                      <StatusBadge status={rec.status} label={rec.status} dot={false} />
                      {rec.overdue && <StatusBadge status="critical" label="Overdue" />}
                      <span style={{ fontSize: 14, fontWeight: 700 }}>{rec.affectedLocation}</span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      {rec.assignedOfficer && (
                        <span className="jr-badge info">
                          Assigned: {rec.assignedOfficer}
                        </span>
                      )}
                      <span className="mono tabular-nums" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        Progress: <strong>{rec.progressPct}%</strong>
                      </span>
                    </div>
                  </div>

                  {/* Details Grid */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      gap: 12,
                      fontSize: 12.5,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>
                        Detected Condition
                      </div>
                      <div style={{ marginTop: 3 }}>{rec.detectedCondition}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>
                        Supporting Evidence
                      </div>
                      <div style={{ marginTop: 3, color: 'var(--text-secondary)' }}>{rec.evidence}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>
                        Expected Outcome
                      </div>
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
                    <strong style={{ color: 'var(--accent-primary)' }}>
                      Recommended Intervention ({rec.urgency}):
                    </strong>{' '}
                    {rec.recommendedAction}
                  </div>

                  {/* Officer remarks, completion report & verification remarks */}
                  {(rec.officerRemarks || rec.completionReport || rec.verificationRemarks) && (
                    <div
                      style={{
                        padding: 10,
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                        fontSize: 12,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      {rec.officerRemarks && (
                        <div>
                          <strong>Officer Remarks:</strong> {rec.officerRemarks}
                        </div>
                      )}
                      {rec.completionReport && (
                        <div>
                          <strong>Completion Report:</strong> {rec.completionReport}
                        </div>
                      )}
                      {rec.verificationRemarks && (
                        <div
                          style={{
                            color:
                              rec.status === 'Returned for Revision'
                                ? 'var(--status-critical)'
                                : 'var(--status-safe)',
                          }}
                        >
                          <strong>Super Admin Review:</strong> {rec.verificationRemarks}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Uploaded Evidence List */}
                  {rec.evidenceUrls?.length > 0 && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                        Uploaded Evidence:
                      </span>
                      {rec.evidenceUrls.map((ev, idx) => (
                        <button
                          key={`${ev.path}-${idx}`}
                          type="button"
                          className="jr-btn sm"
                          onClick={() => handleOpenEvidence(rec.id, ev)}
                        >
                          <FileText size={12} /> {ev.name}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* SUPER ADMIN WORKFLOW CONTROLS */}
                  {isSuperAdmin && (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                        borderTop: '1px solid var(--border-subtle)',
                        paddingTop: 10,
                      }}
                    >
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        {rec.stationId && (
                          <button className="jr-btn sm" onClick={() => openStationDrawer(rec.stationId)}>
                            <Eye size={12} /> Inspect {rec.stationId}
                          </button>
                        )}

                        {rec.status === 'Pending Review' && (
                          <>
                            <button
                              className="jr-btn sm primary"
                              disabled={isBusy}
                              onClick={() =>
                                runWorkflow(rec.id, { operation: 'approve' }, `Action ${rec.id} approved.`)
                              }
                            >
                              Approve Recommendation
                            </button>
                            <button
                              className="jr-btn sm"
                              disabled={isBusy}
                              onClick={() =>
                                runWorkflow(rec.id, { operation: 'dismiss' }, `Action ${rec.id} dismissed.`)
                              }
                            >
                              Dismiss
                            </button>
                          </>
                        )}

                        {['Approved', 'Assigned', 'In Execution', 'Returned for Revision'].includes(
                          rec.status
                        ) && (
                          <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            <select
                              className="jr-select"
                              style={{ fontSize: 12, padding: '5px 8px' }}
                              value={currentOfficerSelection}
                              onChange={(e) =>
                                setSelectedOfficerMap((m) => ({ ...m, [rec.id]: e.target.value }))
                              }
                            >
                              <option value="">Select Active Officer...</option>
                              {sortedOfficers.map((o) => {
                                const isLocalMatch = officerMatchesAction(o, rec, stationMap);
                                const areas = (o.jurisdictions || []).map((j) => j.area_name).join(', ');
                                return (
                                  <option key={o.id} value={o.id}>
                                    {isLocalMatch ? '★ [Jurisdiction Match] ' : ''}
                                    {o.full_name} {areas ? `(${areas})` : ''}
                                  </option>
                                );
                              })}
                            </select>
                            <button
                              className="jr-btn sm primary"
                              disabled={
                                isBusy ||
                                !currentOfficerSelection ||
                                (currentOfficerSelection === rec.assignedOfficerId &&
                                  rec.status === 'Assigned')
                              }
                              onClick={() =>
                                runWorkflow(
                                  rec.id,
                                  {
                                    operation: 'assign',
                                    assignedOfficerId: currentOfficerSelection,
                                  },
                                  `Action ${rec.id} assigned successfully.`
                                )
                              }
                            >
                              {rec.assignedOfficerId ? 'Reassign Officer' : 'Assign Officer'}
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          className="jr-btn sm"
                          onClick={() => setOpenLogsId(openLogsId === rec.id ? null : rec.id)}
                        >
                          <History size={12} /> History ({rec.logs?.length || 0})
                        </button>
                      </div>

                      {rec.status === 'Completion Submitted' && (
                        <div
                          style={{
                            display: 'flex',
                            gap: 8,
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            background: 'var(--bg-elevated)',
                            padding: 10,
                            borderRadius: 'var(--radius-sm)',
                          }}
                        >
                          <input
                            type="text"
                            className="jr-input"
                            style={{ flex: 1, minWidth: 220 }}
                            placeholder="Verification remarks (required if returning to officer)..."
                            value={verifyRemarksVal}
                            onChange={(e) =>
                              setVerificationRemarksMap((m) => ({ ...m, [rec.id]: e.target.value }))
                            }
                          />
                          <button
                            className="jr-btn sm primary"
                            disabled={isBusy}
                            onClick={() =>
                              runWorkflow(
                                rec.id,
                                {
                                  operation: 'verify_close',
                                  verificationRemarks:
                                    verifyRemarksVal || 'Verified and closed by Super Admin.',
                                },
                                `Action ${rec.id} verified and closed.`
                              )
                            }
                          >
                            <CheckCircle2 size={12} /> Verify & Close
                          </button>
                          <button
                            className="jr-btn sm"
                            disabled={isBusy}
                            onClick={() =>
                              runWorkflow(
                                rec.id,
                                {
                                  operation: 'return_revision',
                                  verificationRemarks: verifyRemarksVal,
                                },
                                `Action ${rec.id} returned to officer with remarks.`
                              )
                            }
                          >
                            <RotateCcw size={12} /> Return for Revision
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ADMIN OFFICER EXECUTION CONTROLS */}
                  {isAdmin && (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                        borderTop: '1px solid var(--border-subtle)',
                        paddingTop: 10,
                      }}
                    >
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        {rec.stationId && (
                          <button className="jr-btn sm" onClick={() => openStationDrawer(rec.stationId)}>
                            <Eye size={12} /> Inspect {rec.stationId}
                          </button>
                        )}

                        {rec.status === 'Assigned' && !rec.acknowledgedAt && (
                          <button
                            className="jr-btn sm"
                            disabled={isBusy}
                            onClick={() =>
                              runWorkflow(
                                rec.id,
                                { operation: 'acknowledge' },
                                `Assignment ${rec.id} acknowledged.`
                              )
                            }
                          >
                            Acknowledge Assignment
                          </button>
                        )}

                        {['Assigned', 'Returned for Revision', 'Approved'].includes(rec.status) && (
                          <button
                            className="jr-btn sm primary"
                            disabled={isBusy}
                            onClick={() =>
                              runWorkflow(
                                rec.id,
                                { operation: 'start_execution' },
                                `Execution started for ${rec.id}.`
                              )
                            }
                          >
                            <PlayCircle size={12} /> Start Execution
                          </button>
                        )}

                        <button
                          type="button"
                          className="jr-btn sm"
                          onClick={() => setOpenLogsId(openLogsId === rec.id ? null : rec.id)}
                        >
                          <History size={12} /> History ({rec.logs?.length || 0})
                        </button>
                      </div>

                      {['In Execution', 'Returned for Revision'].includes(rec.status) && (
                        <div
                          style={{
                            padding: 12,
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg-elevated)',
                            border: '1px solid var(--border-subtle)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 10,
                          }}
                        >
                          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                            <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              Progress (%):
                              <input
                                type="number"
                                min={0}
                                max={100}
                                className="jr-input"
                                style={{ width: 80 }}
                                value={progressVal}
                                onChange={(e) =>
                                  setProgressMap((m) => ({ ...m, [rec.id]: e.target.value }))
                                }
                              />
                            </label>

                            <input
                              type="text"
                              className="jr-input"
                              style={{ flex: 1, minWidth: 200 }}
                              placeholder="Field remarks / intervention update..."
                              value={remarksVal}
                              onChange={(e) =>
                                setRemarksMap((m) => ({ ...m, [rec.id]: e.target.value }))
                              }
                            />

                            <button
                              type="button"
                              className="jr-btn sm"
                              disabled={isBusy}
                              onClick={() =>
                                runWorkflow(
                                  rec.id,
                                  {
                                    operation: 'update_progress',
                                    progressPct: Number(progressVal),
                                    remarks: remarksVal,
                                  },
                                  `Progress updated for ${rec.id}.`
                                )
                              }
                            >
                              Save Progress
                            </button>
                          </div>

                          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                            <label
                              className="jr-btn sm"
                              style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                            >
                              <Upload size={12} /> Upload Evidence (Photo / PDF)
                              <input
                                type="file"
                                accept="image/*,.pdf,.txt"
                                style={{ display: 'none' }}
                                onChange={(e) => handleFileUpload(rec.id, e.target.files?.[0])}
                              />
                            </label>

                            <input
                              type="text"
                              className="jr-input"
                              style={{ flex: 1, minWidth: 220 }}
                              placeholder="Completion report summary for Super Admin review..."
                              value={completionVal}
                              onChange={(e) =>
                                setCompletionReportMap((m) => ({ ...m, [rec.id]: e.target.value }))
                              }
                            />

                            <button
                              type="button"
                              className="jr-btn sm primary"
                              disabled={isBusy}
                              onClick={() =>
                                runWorkflow(
                                  rec.id,
                                  {
                                    operation: 'submit_completion',
                                    completionReport: completionVal,
                                    remarks: remarksVal,
                                  },
                                  `Completion report for ${rec.id} submitted to Super Admin.`
                                )
                              }
                            >
                              <CheckCircle2 size={12} /> Submit Completion Report
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Audit Trail Logs */}
                  {openLogsId === rec.id && (
                    <div
                      style={{
                        borderTop: '1px dashed var(--border-default)',
                        paddingTop: 10,
                        fontSize: 11.5,
                        color: 'var(--text-secondary)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                        Action Audit History
                      </div>
                      {(rec.logs || []).length === 0 ? (
                        <div>No workflow logs recorded yet.</div>
                      ) : (
                        rec.logs.map((l) => (
                          <div key={l.id}>
                            <span className="mono">{new Date(l.created_at).toLocaleString()}</span> ·{' '}
                            <strong>{l.actor_name}</strong> ({l.action_type}: {l.from_status || '—'} →{' '}
                            {l.to_status}) {l.remarks ? `— "${l.remarks}"` : ''}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

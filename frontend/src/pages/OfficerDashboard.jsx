import { Link } from 'react-router-dom';
import {
  MapPin,
  ClipboardList,
  PlayCircle,
  Clock,
  CheckCircle2,
  BellRing,
  ArrowRight,
  Eye,
} from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { KpiCard } from '../components/ui/KpiCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState } from '../components/ui/States';

export function OfficerDashboard() {
  const {
    loading,
    officerProfile,
    officerJurisdictions,
    stations,
    decisions,
    actionSummary,
    openStationDrawer,
  } = useJalrakshakData();

  if (loading && stations.length === 0) return <LoadingState />;

  const newAssignments = decisions.filter(
    (d) => d.status === 'Assigned' && !d.acknowledgedAt
  );
  const pendingTasks = decisions.filter(
    (d) => d.status === 'Assigned' || d.status === 'Returned for Revision'
  );
  const inExecution = decisions.filter((d) => d.status === 'In Execution');
  const awaitingVerification = decisions.filter(
    (d) => d.status === 'Completion Submitted'
  );
  const verifiedCompleted = decisions.filter(
    (d) => d.status === 'Verified and Closed'
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Officer Jurisdiction Header */}
      <div className="jr-panel" style={{ padding: '16px 20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--accent-primary)' }}>
              Welcome, {officerProfile?.full_name || 'District Officer'}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
              {officerProfile?.designation} · {officerProfile?.department}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <MapPin size={13} color="var(--accent-primary)" /> Assigned Areas:
              </span>
              {officerJurisdictions.length === 0 ? (
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No jurisdiction mapped yet</span>
              ) : (
                officerJurisdictions.map((j) => (
                  <span key={j.id || j.area_name} className="jr-badge info">
                    {j.area_name}
                  </span>
                ))
              )}
            </div>
          </div>

          <Link to="/actions" className="jr-btn primary">
            Open Action Workspace <ArrowRight size={14} />
          </Link>
        </div>
      </div>

      {/* New Assignment Notification Banner */}
      {newAssignments.length > 0 && (
        <div
          className="jr-panel"
          style={{
            padding: '12px 16px',
            borderLeft: '4px solid var(--status-critical)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BellRing size={18} color="var(--status-critical)" />
            <div style={{ fontSize: 13 }}>
              <strong>{newAssignments.length} New Crisis Assignment(s)</strong> awaiting your
              acknowledgement from the District Super Admin.
            </div>
          </div>
          <Link to="/actions" className="jr-btn sm primary">
            Review & Acknowledge
          </Link>
        </div>
      )}

      {/* Officer Metrics */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14 }}>
        <KpiCard
          label="Assigned Areas"
          value={actionSummary?.assignedAreasCount ?? officerJurisdictions.length}
          icon={MapPin}
          accent="cyan"
          description={`${stations.length} monitoring stations in jurisdiction`}
        />
        <KpiCard
          label="Pending Tasks"
          value={actionSummary?.pendingTasks ?? pendingTasks.length}
          icon={ClipboardList}
          accent="moderate"
          description="Assigned or returned for revision"
        />
        <KpiCard
          label="In Execution"
          value={actionSummary?.inExecution ?? inExecution.length}
          icon={PlayCircle}
          accent="cyan"
          description="Active field interventions"
        />
        <KpiCard
          label="Awaiting Verification"
          value={actionSummary?.awaitingVerification ?? awaitingVerification.length}
          icon={Clock}
          accent="moderate"
          description="Completion reports under review"
        />
        <KpiCard
          label="Verified & Closed"
          value={actionSummary?.verifiedCompleted ?? verifiedCompleted.length}
          icon={CheckCircle2}
          accent="safe"
          description="Approved and closed by Super Admin"
        />
      </div>

      {/* Jurisdiction Stations + Assigned Crisis Queue */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr', gap: 16 }}>
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <div className="jr-panel-title">Groundwater Conditions in Your Jurisdiction</div>
              <div className="jr-panel-subtitle">
                Stations within your assigned tehsils and monitoring zones
              </div>
            </div>
          </div>

          <div className="jr-table-wrap">
            <table className="jr-table">
              <thead>
                <tr>
                  <th>Station</th>
                  <th>Tehsil</th>
                  <th>Depth</th>
                  <th>Risk</th>
                  <th>Inspect</th>
                </tr>
              </thead>
              <tbody>
                {stations.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 20 }}>
                      No DWLR stations currently match your mapped jurisdiction.
                    </td>
                  </tr>
                ) : (
                  stations.slice(0, 12).map((st) => (
                    <tr key={st.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{st.name}</div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {st.id}
                        </div>
                      </td>
                      <td>{st.tehsil}</td>
                      <td className="mono">{st.currentLevelM} m bgl</td>
                      <td>
                        <StatusBadge status={st.risk} label={st.risk} />
                      </td>
                      <td>
                        <button className="jr-btn sm" onClick={() => openStationDrawer(st.id)}>
                          <Eye size={12} /> View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <div className="jr-panel-title">Your Assigned Crisis Actions</div>
              <div className="jr-panel-subtitle">
                Directives assigned to your account by the District Super Admin
              </div>
            </div>
            <Link to="/actions" className="jr-btn sm">
              Manage All
            </Link>
          </div>

          <div className="jr-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {decisions.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: 12 }}>
                No crisis actions are currently assigned to you.
              </div>
            ) : (
              decisions.map((d) => (
                <div
                  key={d.id}
                  style={{
                    padding: 12,
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-elevated)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span className="mono" style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent-primary)' }}>
                      {d.id} · {d.stationId}
                    </span>
                    <StatusBadge status={d.status} label={d.status} dot={false} />
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{d.affectedLocation}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{d.recommendedAction}</div>
                  {d.status === 'Returned for Revision' && d.verificationRemarks && (
                    <div style={{ fontSize: 11.5, color: 'var(--status-critical)' }}>
                      <strong>Returned Remarks:</strong> {d.verificationRemarks}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

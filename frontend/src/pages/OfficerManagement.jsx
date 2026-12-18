import { useState, useEffect } from 'react';
import { Users, UserPlus, Shield, CheckCircle2, XCircle, MapPin } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import {
  fetchJurisdictionOptions,
  createOfficerAccount,
  updateOfficerAccount,
} from '../services/officerService';
import { KpiCard } from '../components/ui/KpiCard';
import { StatusBadge } from '../components/ui/StatusBadge';

export function OfficerManagement() {
  const { session, officers, reloadOfficers } = useJalrakshakData();
  const [options, setOptions] = useState({ tehsils: [], stations: [] });
  const [feedback, setFeedback] = useState(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    role: 'admin',
    designation: 'Field Water Resource Officer',
    department: 'GSDA Nagpur District',
    status: 'Active',
    selectedTehsils: [],
    selectedStationId: '',
  });

  const [editingOfficer, setEditingOfficer] = useState(null);
  const [editTehsils, setEditTehsils] = useState([]);

  useEffect(() => {
    if (!session?.access_token) return;
    fetchJurisdictionOptions(session.access_token)
      .then((res) => setOptions({ tehsils: res.tehsils || [], stations: res.stations || [] }))
      .catch(() => null);
  }, [session]);

  const adminOfficers = officers.filter((o) => o.role !== 'super_admin');
  const activeCount = adminOfficers.filter((o) => o.status === 'Active').length;

  function toggleTehsil(tehsil, targetList, setter) {
    if (targetList.includes(tehsil)) {
      setter(targetList.filter((t) => t !== tehsil));
    } else {
      setter([...targetList, tehsil]);
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const jurisdictions = form.selectedTehsils.map((t) => ({
        areaType: 'tehsil',
        areaName: t,
      }));
      if (form.selectedStationId) {
        const st = options.stations.find((s) => s.id === form.selectedStationId);
        if (st) {
          jurisdictions.push({
            areaType: 'station',
            areaName: st.name,
            stationId: st.id,
          });
        }
      }

      await createOfficerAccount(
        {
          fullName: form.fullName,
          email: form.email,
          password: form.password,
          role: form.role,
          designation: form.designation,
          department: form.department,
          status: form.status,
          jurisdictions,
        },
        session.access_token
      );

      setFeedback({ type: 'success', text: `Governance account created for ${form.fullName}.` });
      setForm({
        fullName: '',
        email: '',
        password: '',
        role: 'admin',
        designation: 'Field Water Resource Officer',
        department: 'GSDA Nagpur District',
        status: 'Active',
        selectedTehsils: [],
        selectedStationId: '',
      });
      await reloadOfficers();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Failed to create officer.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleStatus(officer) {
    const nextStatus = officer.status === 'Active' ? 'Inactive' : 'Active';
    setBusy(true);
    setFeedback(null);
    try {
      await updateOfficerAccount(officer.id, { status: nextStatus }, session.access_token);
      setFeedback({
        type: 'success',
        text: `${officer.full_name} marked as ${nextStatus}.`,
      });
      await reloadOfficers();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Status update failed.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveJurisdictions(officerId) {
    setBusy(true);
    setFeedback(null);
    try {
      const jurisdictions = editTehsils.map((t) => ({ areaType: 'tehsil', areaName: t }));
      await updateOfficerAccount(officerId, { jurisdictions }, session.access_token);
      setFeedback({ type: 'success', text: 'Officer jurisdictions updated.' });
      setEditingOfficer(null);
      await reloadOfficers();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || err.message || 'Failed to update jurisdictions.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Summary KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 14 }}>
        <KpiCard
          label="Registered Officers"
          value={adminOfficers.length}
          icon={Users}
          accent="cyan"
          description="District & Tehsil groundwater authorities"
        />
        <KpiCard
          label="Active Officers"
          value={activeCount}
          icon={CheckCircle2}
          accent="safe"
          description="Authorized for crisis execution & reporting"
        />
        <KpiCard
          label="Inactive Officers"
          value={adminOfficers.length - activeCount}
          icon={XCircle}
          accent="moderate"
          description="Suspended or deactivated accounts"
        />
      </div>

      {feedback && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            background:
              feedback.type === 'error' ? 'var(--status-critical-dim)' : 'var(--status-safe-dim)',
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

      {/* Provision New Officer Form */}
      <form className="jr-panel" onSubmit={handleCreate}>
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <div className="jr-panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <UserPlus size={16} color="var(--accent-primary)" />
              Provision New Admin Officer Account
            </div>
            <div className="jr-panel-subtitle">
              Create individual credentials and assign Nagpur tehsils or monitoring stations
            </div>
          </div>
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
            <span>Officer Full Name *</span>
            <input
              required
              className="jr-input"
              placeholder="e.g. Rajesh Deshmukh"
              value={form.fullName}
              onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>Official Email *</span>
            <input
              type="email"
              required
              className="jr-input"
              placeholder="katol.officer@jalrakshak.gov.in"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>Initial Password (min 8 chars) *</span>
            <input
              type="password"
              required
              minLength={8}
              className="jr-input"
              placeholder="Set initial password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>Governance Role *</span>
            <select
              className="jr-select"
              value={form.role}
              onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
            >
              <option value="admin">Admin Officer</option>
              <option value="policymaker">Policymaker</option>
              <option value="researcher">Researcher</option>
              <option value="water_manager">Water Manager</option>
              <option value="field_officer">Field Officer</option>
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>Designation *</span>
            <input
              required
              className="jr-input"
              value={form.designation}
              onChange={(e) => setForm((f) => ({ ...f, designation: e.target.value }))}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>Department *</span>
            <input
              required
              className="jr-input"
              value={form.department}
              onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>Account Status</span>
            <select
              className="jr-select"
              value={form.status}
              onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
            >
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>Specific Monitoring Station (Optional)</span>
            <select
              className="jr-select"
              value={form.selectedStationId}
              onChange={(e) => setForm((f) => ({ ...f, selectedStationId: e.target.value }))}
            >
              <option value="">None (Tehsil-wide coverage)</option>
              {options.stations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} — {s.name} ({s.tehsil})
                </option>
              ))}
            </select>
          </label>

          <div style={{ gridColumn: '1 / -1' }}>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6, color: 'var(--text-secondary)' }}>
              Assigned Tehsils / Areas (Select one or more from database)
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {options.tehsils.map((t) => {
                const active = form.selectedTehsils.includes(t);
                return (
                  <button
                    type="button"
                    key={t}
                    className={`jr-filter-pill ${active ? 'active' : ''}`}
                    onClick={() =>
                      toggleTehsil(t, form.selectedTehsils, (list) =>
                        setForm((f) => ({ ...f, selectedTehsils: list }))
                      )
                    }
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <button type="submit" className="jr-btn primary" disabled={busy}>
              <UserPlus size={14} />
              {busy ? 'Creating Account...' : 'Create Officer Account'}
            </button>
          </div>
        </div>
      </form>

      {/* Officers Directory Table */}
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <div className="jr-panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Shield size={16} color="var(--accent-primary)" />
              Registered District Officers
            </div>
            <div className="jr-panel-subtitle">
              Manage status, jurisdiction assignments, and workload across Nagpur district
            </div>
          </div>
        </div>

        <div className="jr-table-wrap">
          <table className="jr-table">
            <thead>
              <tr>
                <th>Officer</th>
                <th>Designation & Dept</th>
                <th>Assigned Jurisdictions</th>
                <th>Assigned Actions</th>
                <th>Status</th>
                <th>Manage</th>
              </tr>
            </thead>
            <tbody>
              {adminOfficers.map((off) => (
                <tr key={off.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{off.full_name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{off.email}</div>
                  </td>
                  <td>
                    <div>{off.designation}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{off.department}</div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {(off.jurisdictions || []).length === 0 ? (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>No area assigned</span>
                      ) : (
                        off.jurisdictions.map((j) => (
                          <span key={j.id || j.area_name} className="jr-badge info">
                            <MapPin size={10} /> {j.area_name}
                          </span>
                        ))
                      )}
                    </div>
                    {editingOfficer === off.id && (
                      <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {options.tehsils.map((t) => (
                          <button
                            type="button"
                            key={t}
                            className={`jr-filter-pill ${editTehsils.includes(t) ? 'active' : ''}`}
                            onClick={() => toggleTehsil(t, editTehsils, setEditTehsils)}
                          >
                            {t}
                          </button>
                        ))}
                        <div style={{ width: '100%', display: 'flex', gap: 6, marginTop: 6 }}>
                          <button
                            type="button"
                            className="jr-btn sm primary"
                            onClick={() => handleSaveJurisdictions(off.id)}
                          >
                            Save Areas
                          </button>
                          <button
                            type="button"
                            className="jr-btn sm"
                            onClick={() => setEditingOfficer(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="mono">
                    {off.actionStats?.active || 0} active · {off.actionStats?.closed || 0} closed
                  </td>
                  <td>
                    <StatusBadge
                      status={off.status === 'Active' ? 'safe' : 'critical'}
                      label={off.status}
                    />
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        className="jr-btn sm"
                        disabled={busy}
                        onClick={() => {
                          setEditingOfficer(off.id);
                          setEditTehsils(
                            (off.jurisdictions || [])
                              .filter((j) => j.area_type === 'tehsil')
                              .map((j) => j.area_name)
                          );
                        }}
                      >
                        Edit Areas
                      </button>
                      <button
                        className="jr-btn sm"
                        disabled={busy}
                        onClick={() => handleToggleStatus(off)}
                      >
                        {off.status === 'Active' ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

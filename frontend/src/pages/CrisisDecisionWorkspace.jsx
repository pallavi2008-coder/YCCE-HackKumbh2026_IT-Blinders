import { useState } from 'react';
import { BellRing, ClipboardCheck, MapPin, CheckCircle2 } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { PERMISSIONS } from '../config/rbac';
import { recordDecisionOutcome } from '../services/intelligenceService';
import { CrisisAlerts } from './CrisisAlerts';
import { DecisionSupport } from './DecisionSupport';
import { FieldReports } from './FieldReports';

export function CrisisDecisionWorkspace() {
  const { accessToken, decisions, can, refreshData } = useJalrakshakData();
  const [activeTab, setActiveTab] = useState('alerts');

  // Outcome tracking state
  const [outcomeForm, setOutcomeForm] = useState({
    decisionId: '',
    outcomeStatus: 'Completed',
    beforeLevelM: '',
    afterLevelM: '',
    outcomeNotes: '',
  });
  const effectiveDecisionId = outcomeForm.decisionId || decisions[0]?.id || '';
  const [outcomeSaving, setOutcomeSaving] = useState(false);
  const [outcomeMsg, setOutcomeMsg] = useState('');

  const handleRecordOutcome = async (e) => {
    e.preventDefault();
    if (!effectiveDecisionId) return;
    setOutcomeSaving(true);
    setOutcomeMsg('');
    try {
      const res = await recordDecisionOutcome(effectiveDecisionId, outcomeForm, accessToken);
      setOutcomeMsg(
        `Outcome '${res.outcome.outcomeStatus}' recorded for ${effectiveDecisionId}${
          res.outcome.deltaM !== null ? ` (Δ=${res.outcome.deltaM} m)` : ''
        }.`
      );
      if (refreshData) await refreshData();
    } catch (err) {
      setOutcomeMsg(`Error: ${err?.response?.data?.message || err.message}`);
    } finally {
      setOutcomeSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Workflow Header */}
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
          <h2 style={{ margin: 0, fontSize: 18 }}>Module 4 — Crisis-Activated Decision Support</h2>
          <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
            End-to-End Traceable Workflow: ALERT → GROUNDED DECISION SUPPORT → FIELD IMPLEMENTATION → GEO-TAGGED REPORT → OUTCOME
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`jr-btn ${activeTab === 'alerts' ? 'primary' : ''}`}
            onClick={() => setActiveTab('alerts')}
          >
            <BellRing size={14} /> 1. Alerts & Multilingual
          </button>
          {can(PERMISSIONS.INTERVENTIONS_READ) && (
            <button
              type="button"
              className={`jr-btn ${activeTab === 'decisions' ? 'primary' : ''}`}
              onClick={() => setActiveTab('decisions')}
            >
              <ClipboardCheck size={14} /> 2. Decisions & Outcomes
            </button>
          )}
          {can(PERMISSIONS.FIELD_REPORTS_READ) && (
            <button
              type="button"
              className={`jr-btn ${activeTab === 'field' ? 'primary' : ''}`}
              onClick={() => setActiveTab('field')}
            >
              <MapPin size={14} /> 3. Geo-Tagged Field Reports
            </button>
          )}
        </div>
      </div>

      {activeTab === 'alerts' && <CrisisAlerts />}

      {activeTab === 'decisions' && (
        <>
          <div className="jr-panel" style={{ padding: 16 }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>
              <CheckCircle2 size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              Record Implementation Outcome & Before/After Groundwater Comparison
            </h3>
            <form onSubmit={handleRecordOutcome} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
              <select
                className="jr-select"
                value={effectiveDecisionId}
                onChange={(e) => setOutcomeForm({ ...outcomeForm, decisionId: e.target.value })}
              >
                {decisions.length === 0 ? (
                  <option value="">No decisions in your scope</option>
                ) : (
                  decisions.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.id} — {d.affectedLocation || d.affected_location} ({d.status})
                    </option>
                  ))
                )}
              </select>
              <select
                className="jr-select"
                value={outcomeForm.outcomeStatus}
                onChange={(e) => setOutcomeForm({ ...outcomeForm, outcomeStatus: e.target.value })}
              >
                <option value="Completed">Completed</option>
                <option value="Pending">Pending</option>
                <option value="Unsuccessful">Unsuccessful</option>
              </select>
              <input
                className="jr-input"
                type="number"
                step="0.01"
                placeholder="Before Level (m)"
                value={outcomeForm.beforeLevelM}
                onChange={(e) => setOutcomeForm({ ...outcomeForm, beforeLevelM: e.target.value })}
              />
              <input
                className="jr-input"
                type="number"
                step="0.01"
                placeholder="Follow-up Level (m)"
                value={outcomeForm.afterLevelM}
                onChange={(e) => setOutcomeForm({ ...outcomeForm, afterLevelM: e.target.value })}
              />
              <input
                className="jr-input"
                placeholder="Outcome observations / notes"
                value={outcomeForm.outcomeNotes}
                onChange={(e) => setOutcomeForm({ ...outcomeForm, outcomeNotes: e.target.value })}
              />
              <button type="submit" className="jr-btn primary" disabled={outcomeSaving}>
                {outcomeSaving ? 'Recording...' : 'Record Outcome'}
              </button>
            </form>
            {outcomeMsg && <p style={{ margin: '8px 0 0', fontSize: 12, fontWeight: 600 }}>{outcomeMsg}</p>}
          </div>

          <DecisionSupport />
        </>
      )}

      {activeTab === 'field' && <FieldReports />}
    </div>
  );
}

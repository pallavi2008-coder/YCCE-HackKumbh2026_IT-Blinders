import { useState } from 'react';
import { FileDown, Landmark, ShieldCheck, Users } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { PERMISSIONS, ROLES } from '../config/rbac';
import { downloadExportFile } from '../services/intelligenceService';
import { ReportsData } from './ReportsData';
import { PolicyBriefs } from './PolicyBriefs';
import { AuditGovernance } from './AuditGovernance';
import { OfficerManagement } from './OfficerManagement';

export function GovernanceAndReports() {
  const { accessToken, userRole, can } = useJalrakshakData();
  const [activeTab, setActiveTab] = useState(
    can(PERMISSIONS.EXPORTS_READ) ? 'exports' : can(PERMISSIONS.POLICY_READ) ? 'policy' : 'audit'
  );
  const [riskFilter, setRiskFilter] = useState('all');
  const [tehsilFilter, setTehsilFilter] = useState('');
  const [exportMsg, setExportMsg] = useState('');

  const handleDownload = async (endpoint, format, filename) => {
    setExportMsg('');
    try {
      const params = { format };
      if (riskFilter !== 'all') params.risk = riskFilter;
      if (tehsilFilter.trim()) params.tehsil = tehsilFilter.trim();
      await downloadExportFile(endpoint, params, accessToken, filename);
      setExportMsg(`Downloaded ${filename} reflecting current database records and filters.`);
    } catch (err) {
      setExportMsg(`Export failed: ${err?.response?.data?.message || err.message}`);
    }
  };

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
          <h2 style={{ margin: 0, fontSize: 18 }}>Module 5 — Governance, RBAC, Knowledge Base & Exports</h2>
          <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
            Database-backed CSV/PDF exports, regional groundwater policy knowledge base, immutable audit logs, and RBAC administration
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {can(PERMISSIONS.EXPORTS_READ) && (
            <button
              type="button"
              className={`jr-btn ${activeTab === 'exports' ? 'primary' : ''}`}
              onClick={() => setActiveTab('exports')}
            >
              <FileDown size={14} /> CSV & PDF Exports
            </button>
          )}
          {can(PERMISSIONS.POLICY_READ) && (
            <button
              type="button"
              className={`jr-btn ${activeTab === 'policy' ? 'primary' : ''}`}
              onClick={() => setActiveTab('policy')}
            >
              <Landmark size={14} /> Policy Knowledge Base
            </button>
          )}
          {can(PERMISSIONS.AUDIT_LOGS_READ) && (
            <button
              type="button"
              className={`jr-btn ${activeTab === 'audit' ? 'primary' : ''}`}
              onClick={() => setActiveTab('audit')}
            >
              <ShieldCheck size={14} /> Audit Trail
            </button>
          )}
          {userRole === ROLES.SUPER_ADMIN && (
            <button
              type="button"
              className={`jr-btn ${activeTab === 'officers' ? 'primary' : ''}`}
              onClick={() => setActiveTab('officers')}
            >
              <Users size={14} /> Roles & Officers
            </button>
          )}
        </div>
      </div>

      {activeTab === 'exports' && can(PERMISSIONS.EXPORTS_READ) && (
        <>
          <div className="jr-panel" style={{ padding: 16 }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Filtered Database Export Center (CSV & Official PDF)</h3>
            <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--text-secondary)' }}>
              Exports query live Supabase records directly and apply your active Risk & Tehsil filters.
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <select className="jr-select" value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)}>
                <option value="all">All Risk Tiers</option>
                <option value="critical">Critical Only</option>
                <option value="moderate">Moderate Only</option>
                <option value="safe">Safe Only</option>
              </select>
              <input
                className="jr-input"
                placeholder="Filter by Tehsil (optional)"
                value={tehsilFilter}
                onChange={(e) => setTehsilFilter(e.target.value)}
              />
              <button
                type="button"
                className="jr-btn primary"
                onClick={() => handleDownload('/exports/report', 'pdf', 'jalrakshak-executive-report.pdf')}
              >
                <FileDown size={14} /> Executive Report (PDF)
              </button>
              <button
                type="button"
                className="jr-btn"
                onClick={() => handleDownload('/exports/stations', 'pdf', 'jalrakshak-stations.pdf')}
              >
                Stations (PDF)
              </button>
              <button
                type="button"
                className="jr-btn"
                onClick={() => handleDownload('/exports/stations', 'csv', 'jalrakshak-stations.csv')}
              >
                Stations (CSV)
              </button>
              <button
                type="button"
                className="jr-btn"
                onClick={() => handleDownload('/exports/alerts', 'pdf', 'jalrakshak-alerts.pdf')}
              >
                Alerts (PDF)
              </button>
              <button
                type="button"
                className="jr-btn"
                onClick={() => handleDownload('/exports/alerts', 'csv', 'jalrakshak-alerts.csv')}
              >
                Alerts (CSV)
              </button>
            </div>
            {exportMsg && <p style={{ margin: '10px 0 0', fontSize: 12, fontWeight: 600 }}>{exportMsg}</p>}
          </div>

          <ReportsData />
        </>
      )}

      {activeTab === 'policy' && can(PERMISSIONS.POLICY_READ) && <PolicyBriefs />}
      {activeTab === 'audit' && can(PERMISSIONS.AUDIT_LOGS_READ) && <AuditGovernance />}
      {activeTab === 'officers' && userRole === ROLES.SUPER_ADMIN && <OfficerManagement />}
    </div>
  );
}

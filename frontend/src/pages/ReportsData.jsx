import { useState, useMemo } from 'react';
import { FileBarChart2, Download, Printer, Server, Database } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { StationComparisonChart } from '../components/charts/StationComparisonChart';
import { RiskDistributionChart } from '../components/charts/RiskDistributionChart';
import { StatusBadge } from '../components/ui/StatusBadge';
import { LoadingState, ErrorState } from '../components/ui/States';
import { exportToCsv, formatDateTime, getRiskLabel } from '../utils/groundwaterUtils';

export function ReportsData() {
  const { loading, error, refreshData, stations, summary, alerts, backendHealth, provenance } = useJalrakshakData();
  const [reportScope, setReportScope] = useState('all');

  const scopedStations = useMemo(() => {
    if (reportScope === 'all') return stations;
    return stations.filter((s) => s.risk === reportScope);
  }, [stations, reportScope]);

  const tehsilStats = useMemo(() => {
    const map = new Map();
    stations.forEach((s) => {
      if (!map.has(s.tehsil)) {
        map.set(s.tehsil, { tehsil: s.tehsil, count: 0, totalLevel: 0, critical: 0 });
      }
      const entry = map.get(s.tehsil);
      entry.count += 1;
      entry.totalLevel += s.currentLevelM;
      if (s.risk === 'critical') entry.critical += 1;
    });
    return Array.from(map.values()).map((e) => ({
      ...e,
      avgLevelM: Number((e.totalLevel / e.count).toFixed(2)),
    }));
  }, [stations]);

  function handleExportCsv() {
    const rows = scopedStations.map((s) => ({
      Station_ID: s.id,
      Station_Name: s.name,
      Tehsil: s.tehsil,
      Aquifer: s.aquiferType,
      Current_Depth_m_bgl: s.currentLevelM,
      Change_30d_m: s.change30dM,
      Critical_Threshold_m: s.criticalThresholdM,
      Risk_Classification: getRiskLabel(s.risk),
      Telemetry_Integrity_Pct: s.reliabilityPct,
      Last_Measurement: s.lastMeasurement,
    }));
    exportToCsv(`jalrakshak-nagpur-dwlr-${reportScope}.csv`, rows);
  }

  function handleExportJson() {
    const payload = {
      generatedAt: new Date().toISOString(),
      provenance,
      summary,
      stations: scopedStations,
      activeAlerts: alerts.filter((a) => a.status !== 'Resolved'),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jalrakshak-nagpur-report-${reportScope}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading && !summary) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={refreshData} />;
  if (!summary) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Report Generator Header */}
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h1 style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <FileBarChart2 size={16} color="var(--accent-primary)" />
              Reports, Coverage & Data Governance
            </h1>
            <p className="jr-panel-subtitle">
              Generate district groundwater briefs, export DWLR datasets, and audit telemetry API connectivity
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <select
              className="jr-select"
              value={reportScope}
              onChange={(e) => setReportScope(e.target.value)}
              aria-label="Report station scope"
            >
              <option value="all">All Stations ({stations.length})</option>
              <option value="critical">Critical Only ({summary.criticalCount})</option>
              <option value="moderate">Moderate Risk Only ({summary.moderateCount})</option>
              <option value="safe">Safe Only ({summary.safeCount})</option>
            </select>

            <button className="jr-btn primary sm" onClick={handleExportCsv}>
              <Download size={13} /> Export CSV
            </button>
            <button className="jr-btn sm" onClick={handleExportJson}>
              <Download size={13} /> Export JSON
            </button>
            <button className="jr-btn sm" onClick={() => window.print()}>
              <Printer size={13} /> Print Brief
            </button>
          </div>
        </div>

        <div className="jr-panel-body jr-grid-2">
          {/* Data Source & Backend Audit */}
          <div className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
                <Server size={14} color="var(--accent-primary)" /> Telemetry & Backend Source Status
              </span>
              <StatusBadge
                status={backendHealth?.online ? 'online' : 'moderate'}
                label={backendHealth?.online ? 'Health Endpoint OK' : 'Demo Adapter Active'}
              />
            </div>

            <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div><strong>Dataset Mode:</strong> {provenance?.label}</div>
              <div><strong>Standard Schema:</strong> {provenance?.sourceStandard}</div>
              <div><strong>Backend Probe URL:</strong> <code className="mono">{backendHealth?.baseUrl}/health</code></div>
              <div><strong>Backend Message:</strong> {backendHealth?.message}</div>
              <div><strong>Last Telemetry Sync:</strong> {formatDateTime(provenance?.lastSyncIso)}</div>
            </div>
          </div>

          {/* Tehsil Summary Table */}
          <div className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
              <Database size={14} color="var(--accent-secondary)" /> Tehsil Groundwater Coverage
            </div>
            <div className="jr-table-wrap" style={{ maxHeight: 190 }}>
              <table className="jr-table">
                <thead>
                  <tr>
                    <th>Tehsil</th>
                    <th>Stations</th>
                    <th>Mean Depth</th>
                    <th>Critical</th>
                  </tr>
                </thead>
                <tbody>
                  {tehsilStats.map((row) => (
                    <tr key={row.tehsil}>
                      <td style={{ fontWeight: 600 }}>{row.tehsil}</td>
                      <td className="mono tabular-nums">{row.count}</td>
                      <td className="mono tabular-nums">{row.avgLevelM} m</td>
                      <td className="mono tabular-nums" style={{ color: row.critical > 0 ? 'var(--status-critical)' : 'var(--status-safe)' }}>
                        {row.critical}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="jr-grid-analytics">
        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h3 className="jr-panel-title">Depth vs Critical Threshold Across Deepest Stations</h3>
              <p className="jr-panel-subtitle">Comparative district assessment for reporting period</p>
            </div>
          </div>
          <div className="jr-panel-body">
            <StationComparisonChart stations={scopedStations} height={280} />
          </div>
        </div>

        <div className="jr-panel">
          <div className="jr-panel-header">
            <div className="jr-panel-title-group">
              <h3 className="jr-panel-title">District Risk Share</h3>
              <p className="jr-panel-subtitle">Current classification summary</p>
            </div>
          </div>
          <div className="jr-panel-body">
            <RiskDistributionChart
              safeCount={summary.safeCount}
              moderateCount={summary.moderateCount}
              criticalCount={summary.criticalCount}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

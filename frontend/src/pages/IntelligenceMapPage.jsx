import { useState, useMemo, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { MapPin, Eye, Filter, ShieldCheck, TrendingUp } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { fetchStationRiskAssessment } from '../services/intelligenceService';
import { NagpurIntelligenceMap } from '../components/map/NagpurIntelligenceMap';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ExplainableRiskCard } from '../components/ui/ExplainableRiskCard';
import { LoadingState, ErrorState } from '../components/ui/States';
import { formatDateTime, getRiskLabel, getTrendLabel } from '../utils/groundwaterUtils';

export function IntelligenceMapPage() {
  const { loading, error, refreshData, stations, alerts, openStationDrawer, preferences, session } =
    useJalrakshakData();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramStation = searchParams.get('station');

  const [manualStationId, setManualStationId] = useState(null);
  const [tehsilFilter, setTehsilFilter] = useState('all');
  const [riskProfile, setRiskProfile] = useState(null);

  const selectedStationId = manualStationId || paramStation || 'DWLR-NGP-01';

  function handleSelectStation(id) {
    setManualStationId(id);
    if (paramStation) {
      setSearchParams({ station: id }, { replace: true });
    }
  }

  const tehsils = useMemo(
    () => Array.from(new Set(stations.map((s) => s.tehsil))).sort(),
    [stations]
  );

  const selectedStation = useMemo(
    () => stations.find((s) => s.id === selectedStationId) || stations[0] || null,
    [stations, selectedStationId]
  );

  useEffect(() => {
    if (!session?.access_token || !selectedStation?.id) return undefined;
    let active = true;
    fetchStationRiskAssessment(selectedStation.id, 30, session.access_token)
      .then((res) => {
        if (active) setRiskProfile(res.decisionProfile || null);
      })
      .catch(() => {
        if (active) setRiskProfile(null);
      });
    return () => {
      active = false;
    };
  }, [session, selectedStation?.id]);

  if (loading && stations.length === 0) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={refreshData} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="jr-panel">
        <div className="jr-panel-header">
          <div className="jr-panel-title-group">
            <h1 style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <MapPin size={16} color="var(--accent-primary)" />
              Nagpur Geospatial Intelligence Explorer
            </h1>
            <p className="jr-panel-subtitle">
              Full-district Leaflet view with zoom-aware clustering, tehsil filtering, and station telemetry inspection
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Filter size={14} color="var(--text-muted)" />
            <select
              className="jr-select"
              value={tehsilFilter}
              onChange={(e) => setTehsilFilter(e.target.value)}
              aria-label="Filter map by tehsil"
            >
              <option value="all">All Tehsils ({tehsils.length})</option>
              {tehsils.map((t) => (
                <option key={t} value={t}>
                  {t} Tehsil
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="jr-panel-body jr-grid-map-overview">
          <NagpurIntelligenceMap
            stations={stations}
            alerts={alerts}
            selectedStationId={selectedStationId}
            onSelectStation={handleSelectStation}
            onInspectStation={openStationDrawer}
            tehsilFilter={tehsilFilter}
            height={580}
            initialClustering={preferences.showClusteringByDefault}
          />

          {/* Right Selected Station Details Sidebar */}
          {selectedStation && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="jr-panel-elevated" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-primary)' }}>
                    {selectedStation.id}
                  </span>
                  <StatusBadge status={selectedStation.risk} label={getRiskLabel(selectedStation.risk)} />
                </div>

                <div>
                  <h3 style={{ fontSize: 16, fontWeight: 700 }}>{selectedStation.name}</h3>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {selectedStation.location} · {selectedStation.tehsil} ({selectedStation.zone})
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12 }}>
                  <div style={{ background: 'var(--bg-card)', padding: 9, borderRadius: 4, border: '1px solid var(--border-subtle)' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: 10.5, display: 'block' }}>Current Depth</span>
                    <strong className="tabular-nums" style={{ fontSize: 17 }}>{selectedStation.currentLevelM} m bgl</strong>
                  </div>
                  <div style={{ background: 'var(--bg-card)', padding: 9, borderRadius: 4, border: '1px solid var(--border-subtle)' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: 10.5, display: 'block' }}>30d Trend</span>
                    <strong className="tabular-nums" style={{ fontSize: 14 }}>
                      {getTrendLabel(selectedStation.trend)} ({selectedStation.change30dM >= 0 ? `+${selectedStation.change30dM}` : selectedStation.change30dM}m)
                    </strong>
                  </div>
                  <div style={{ background: 'var(--bg-card)', padding: 9, borderRadius: 4, border: '1px solid var(--border-subtle)' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: 10.5, display: 'block' }}>Coordinates</span>
                    <span className="mono" style={{ fontSize: 11 }}>{selectedStation.lat.toFixed(4)}, {selectedStation.lng.toFixed(4)}</span>
                  </div>
                  <div style={{ background: 'var(--bg-card)', padding: 9, borderRadius: 4, border: '1px solid var(--border-subtle)' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: 10.5, display: 'block' }}>Last Sync</span>
                    <span className="tabular-nums" style={{ fontSize: 11 }}>{formatDateTime(selectedStation.lastMeasurement)}</span>
                  </div>
                </div>

                {riskProfile && (
                  <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <ShieldCheck size={13} color="var(--accent-primary)" /> Crisis Decision Status
                      </span>
                      <StatusBadge
                        status={
                          riskProfile.riskLevel === 'CRITICAL' || riskProfile.riskLevel === 'HIGH'
                            ? 'critical'
                            : riskProfile.riskLevel === 'SENSOR_QUALITY_ISSUE'
                              ? 'moderate'
                              : riskProfile.riskLevel === 'CONVENTION_UNCONFIRMED'
                                ? 'demo'
                                : 'safe'
                        }
                        label={riskProfile.riskLevel}
                      />
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      Convention: <code className="mono">{riskProfile.measurementConvention}</code> · Source: {riskProfile.dataSourceType}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-primary)' }}>
                      {riskProfile.recommendedNextAction}
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="jr-btn sm primary" onClick={() => openStationDrawer(selectedStation.id)}>
                    <Eye size={12} /> Full Telemetry Drawer
                  </button>
                  <Link to="/forecasting" className="jr-btn sm">
                    <TrendingUp size={12} /> Open Forecast
                  </Link>
                </div>

                <button
                  className="jr-btn primary sm"
                  onClick={() => openStationDrawer(selectedStation.id)}
                >
                  <Eye size={13} /> Open Full Station Drawer
                </button>
              </div>

              <ExplainableRiskCard station={selectedStation} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

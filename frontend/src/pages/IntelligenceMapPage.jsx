import { useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MapPin, Eye, Filter } from 'lucide-react';
import { useJalrakshakData } from '../hooks/useJalrakshakData';
import { NagpurIntelligenceMap } from '../components/map/NagpurIntelligenceMap';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ExplainableRiskCard } from '../components/ui/ExplainableRiskCard';
import { LoadingState, ErrorState } from '../components/ui/States';
import { formatDateTime, getRiskLabel, getTrendLabel } from '../utils/groundwaterUtils';

export function IntelligenceMapPage() {
  const { loading, error, refreshData, stations, alerts, openStationDrawer, preferences } = useJalrakshakData();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramStation = searchParams.get('station');

  const [manualStationId, setManualStationId] = useState(null);
  const [tehsilFilter, setTehsilFilter] = useState('all');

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

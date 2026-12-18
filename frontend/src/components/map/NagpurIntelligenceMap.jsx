import { useState, useMemo, useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { Layers, Plus, Minus, LocateFixed, AlertTriangle, ExternalLink } from 'lucide-react';
import {
  NAGPUR_MAP_CENTER,
  NAGPUR_DEFAULT_ZOOM,
  filterStationsForMap,
  clusterStationsByZoom,
} from '../../services/gisService';
import { formatDateTime, getRiskColor, getRiskLabel, getTrendLabel } from '../../utils/groundwaterUtils';
import { StatusBadge } from '../ui/StatusBadge';

function createStationDivIcon(station, isSelected) {
  const color = getRiskColor(station.risk);
  const size = isSelected ? 20 : station.risk === 'critical' ? 16 : 14;
  const pulseHtml =
    station.risk === 'critical'
      ? `<span class="marker-pulse-ring" style="position:absolute;inset:-6px;border-radius:50%;border:2px solid ${color};opacity:0.7;"></span>`
      : '';
  const ringBorder = isSelected ? '#35D6E8' : '#07111F';

  return L.divIcon({
    className: 'jr-leaflet-div-icon',
    iconSize: [size + 10, size + 10],
    iconAnchor: [(size + 10) / 2, (size + 10) / 2],
    html: `
      <div style="position:relative;width:${size + 10}px;height:${size + 10}px;display:flex;align-items:center;justify-content:center;">
        ${pulseHtml}
        <span style="
          width:${size}px;
          height:${size}px;
          border-radius:50%;
          background:${color};
          border:2.5px solid ${ringBorder};
          box-shadow:0 0 10px ${color}80;
          display:block;
        "></span>
      </div>
    `,
  });
}

function createClusterDivIcon(cluster) {
  const color = getRiskColor(cluster.dominantRisk);
  return L.divIcon({
    className: 'jr-leaflet-div-icon',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    html: `
      <div style="
        width:34px;
        height:34px;
        border-radius:50%;
        background:rgba(13, 27, 42, 0.94);
        border:2px solid ${color};
        box-shadow:0 0 12px ${color}55;
        color:#F1F5F9;
        font-family:'JetBrains Mono',monospace;
        font-size:12px;
        font-weight:700;
        display:flex;
        align-items:center;
        justify-content:center;
      ">${cluster.count}</div>
    `,
  });
}

function MapController({ selectedStation, onZoomChange, resetSignal }) {
  const map = useMap();

  useMapEvents({
    zoomend: () => {
      onZoomChange(map.getZoom());
    },
  });

  useEffect(() => {
    if (selectedStation) {
      map.flyTo([selectedStation.lat, selectedStation.lng], Math.max(map.getZoom(), 11), {
        duration: 0.65,
      });
    }
  }, [selectedStation, map]);

  useEffect(() => {
    if (resetSignal > 0) {
      map.setView(NAGPUR_MAP_CENTER, NAGPUR_DEFAULT_ZOOM, { animate: true });
    }
  }, [resetSignal, map]);

  return null;
}

function CustomZoomControls({ onReset }) {
  const map = useMap();
  return (
    <div
      style={{
        position: 'absolute',
        top: 12,
        right: 12,
        zIndex: 420,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      <button
        className="jr-icon-btn"
        onClick={() => map.zoomIn()}
        title="Zoom in"
        style={{ background: 'rgba(9, 21, 34, 0.92)' }}
      >
        <Plus size={15} />
      </button>
      <button
        className="jr-icon-btn"
        onClick={() => map.zoomOut()}
        title="Zoom out"
        style={{ background: 'rgba(9, 21, 34, 0.92)' }}
      >
        <Minus size={15} />
      </button>
      <button
        className="jr-icon-btn"
        onClick={onReset}
        title="Reset to Nagpur District"
        style={{ background: 'rgba(9, 21, 34, 0.92)' }}
      >
        <LocateFixed size={15} />
      </button>
    </div>
  );
}

export function NagpurIntelligenceMap({
  stations,
  alerts = [],
  selectedStationId,
  onSelectStation,
  onInspectStation,
  height = 440,
  tehsilFilter = 'all',
  initialClustering = true,
}) {
  const [riskFilter, setRiskFilter] = useState('all');
  const [clusteringEnabled, setClusteringEnabled] = useState(initialClustering);
  const [zoom, setZoom] = useState(NAGPUR_DEFAULT_ZOOM);
  const [resetSignal, setResetSignal] = useState(0);

  const filteredStations = useMemo(
    () => filterStationsForMap(stations, riskFilter, tehsilFilter),
    [stations, riskFilter, tehsilFilter]
  );

  const mapItems = useMemo(
    () => clusterStationsByZoom(filteredStations, zoom, clusteringEnabled),
    [filteredStations, zoom, clusteringEnabled]
  );

  const selectedStation = useMemo(
    () => stations.find((s) => s.id === selectedStationId) || null,
    [stations, selectedStationId]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Map Filter Toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div className="jr-filter-group">
          {[
            { key: 'all', label: `All (${stations.length})` },
            { key: 'critical', label: `Critical (${stations.filter((s) => s.risk === 'critical').length})` },
            { key: 'moderate', label: `Moderate (${stations.filter((s) => s.risk === 'moderate').length})` },
            { key: 'safe', label: `Safe (${stations.filter((s) => s.risk === 'safe').length})` },
          ].map((opt) => (
            <button
              key={opt.key}
              className={`jr-filter-pill ${riskFilter === opt.key ? 'active' : ''}`}
              onClick={() => setRiskFilter(opt.key)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          className={`jr-btn sm ${clusteringEnabled ? 'primary' : ''}`}
          onClick={() => setClusteringEnabled((v) => !v)}
          title="Toggle zoom-aware station clustering"
        >
          <Layers size={13} />
          Clustering: {clusteringEnabled ? 'ON' : 'OFF'}
        </button>
      </div>

      {/* Map Canvas */}
      <div className="jr-map-wrapper" style={{ height }}>
        <MapContainer
          center={NAGPUR_MAP_CENTER}
          zoom={NAGPUR_DEFAULT_ZOOM}
          zoomControl={false}
          style={{ width: '100%', height: '100%' }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <MapController
            selectedStation={selectedStation}
            onZoomChange={setZoom}
            resetSignal={resetSignal}
          />

          <CustomZoomControls onReset={() => setResetSignal((n) => n + 1)} />

          {mapItems.map((item) => {
            if (item.type === 'cluster') {
              return (
                <Marker
                  key={item.id}
                  position={[item.lat, item.lng]}
                  icon={createClusterDivIcon(item)}
                >
                  <Popup>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                        Nagpur Cluster ({item.count} Stations)
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        Zoom in or disable clustering to inspect individual DWLR stations:
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {item.stations.map((st) => (
                          <button
                            key={st.id}
                            onClick={() => onSelectStation?.(st.id)}
                            style={{
                              background: 'var(--bg-card)',
                              border: '1px solid var(--border-subtle)',
                              borderRadius: 4,
                              padding: '5px 8px',
                              cursor: 'pointer',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              fontSize: 11,
                              color: 'var(--text-primary)',
                            }}
                          >
                            <span>{st.id} · {st.tehsil}</span>
                            <span style={{ color: getRiskColor(st.risk), fontWeight: 600 }}>
                              {st.currentLevelM}m
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </Popup>
                </Marker>
              );
            }

            const st = item.station;
            const stAlert = alerts.find((a) => a.stationId === st.id && a.status !== 'Resolved');
            const isSelected = st.id === selectedStationId;

            return (
              <Marker
                key={st.id}
                position={[st.lat, st.lng]}
                icon={createStationDivIcon(st, isSelected)}
                eventHandlers={{
                  click: () => onSelectStation?.(st.id),
                }}
              >
                <Popup>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span className="mono" style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-primary)' }}>
                        {st.id}
                      </span>
                      <StatusBadge status={st.risk} label={getRiskLabel(st.risk)} />
                    </div>

                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{st.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {st.location} ({st.tehsil})
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 11.5, background: 'var(--bg-card)', padding: 8, borderRadius: 4, border: '1px solid var(--border-subtle)' }}>
                      <div>
                        <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 10 }}>Water Depth</span>
                        <strong className="tabular-nums">{st.currentLevelM} m bgl</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 10 }}>30d Trend</span>
                        <strong className="tabular-nums" style={{ color: st.change30dM > 0.5 ? 'var(--status-critical)' : 'var(--text-primary)' }}>
                          {getTrendLabel(st.trend)} ({st.change30dM >= 0 ? `+${st.change30dM}` : st.change30dM}m)
                        </strong>
                      </div>
                      <div style={{ gridColumn: '1 / -1' }}>
                        <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 10 }}>Last Measurement</span>
                        <span className="tabular-nums">{formatDateTime(st.lastMeasurement)}</span>
                      </div>
                    </div>

                    {stAlert && (
                      <div style={{ fontSize: 11, color: stAlert.severity === 'critical' ? 'var(--status-critical)' : 'var(--status-moderate)', display: 'flex', alignItems: 'flex-start', gap: 5 }}>
                        <AlertTriangle size={12} style={{ marginTop: 2, flexShrink: 0 }} />
                        <span>{stAlert.title}</span>
                      </div>
                    )}

                    {onInspectStation && (
                      <button
                        className="jr-btn sm primary"
                        onClick={() => onInspectStation(st.id)}
                        style={{ width: '100%' }}
                      >
                        Inspect Station Details <ExternalLink size={12} />
                      </button>
                    )}
                  </div>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>

        {/* Map Legend */}
        <div className="jr-map-legend">
          <div style={{ fontWeight: 700, fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
            DWLR Risk Legend
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span className="jr-status-dot safe" /> Safe
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span className="jr-status-dot moderate" /> Moderate
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span className="jr-status-dot critical" /> Critical
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

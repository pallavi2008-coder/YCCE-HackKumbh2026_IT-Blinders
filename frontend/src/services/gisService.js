/**
 * GIS Spatial Intelligence Adapter
 * Separates map marker & clustering logic from UI components so Member 4's
 * GeoJSON/PostGIS/MongoDB geospatial endpoints can plug in directly.
 */

export const NAGPUR_MAP_CENTER = [21.1458, 79.0882];
export const NAGPUR_DEFAULT_ZOOM = 10;

export function filterStationsForMap(stations, riskFilter = 'all', tehsilFilter = 'all') {
  return stations.filter((s) => {
    const matchRisk = riskFilter === 'all' || s.risk === riskFilter;
    const matchTehsil = tehsilFilter === 'all' || s.tehsil === tehsilFilter;
    return matchRisk && matchTehsil;
  });
}

/**
 * Pure JS zoom-aware spatial grid clustering so React 19 + Leaflet 1.9 works
 * reliably without third-party markercluster peer-dependency conflicts.
 */
export function clusterStationsByZoom(stations, zoom, enableClustering = true) {
  if (!enableClustering || zoom >= 12) {
    return stations.map((s) => ({
      type: 'station',
      id: s.id,
      lat: s.lat,
      lng: s.lng,
      station: s,
    }));
  }

  const cellSize = zoom <= 9 ? 0.18 : zoom === 10 ? 0.11 : 0.06;
  const buckets = new Map();

  stations.forEach((station) => {
    const gx = Math.floor(station.lat / cellSize);
    const gy = Math.floor(station.lng / cellSize);
    const key = `${gx}:${gy}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(station);
  });

  const result = [];
  buckets.forEach((group, key) => {
    if (group.length === 1) {
      const s = group[0];
      result.push({
        type: 'station',
        id: s.id,
        lat: s.lat,
        lng: s.lng,
        station: s,
      });
    } else {
      const lat = group.reduce((sum, s) => sum + s.lat, 0) / group.length;
      const lng = group.reduce((sum, s) => sum + s.lng, 0) / group.length;
      const hasCritical = group.some((s) => s.risk === 'critical');
      const hasModerate = group.some((s) => s.risk === 'moderate');
      result.push({
        type: 'cluster',
        id: `cluster-${key}`,
        lat,
        lng,
        count: group.length,
        dominantRisk: hasCritical ? 'critical' : hasModerate ? 'moderate' : 'safe',
        stations: group,
      });
    }
  });

  return result;
}

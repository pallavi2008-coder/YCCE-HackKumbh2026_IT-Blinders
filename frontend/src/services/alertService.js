import { apiClient } from './apiClient';
import { supabase } from '../lib/supabaseClient';
import { DEMONSTRATION_ALERTS } from '../data/nagpurStations';

function mapSupabaseAlert(row) {
  return {
    id: row.id,
    stationId: row.station_id,
    stationName: row.station_name,
    location: row.location,
    severity: row.severity,
    status: row.status,
    detectedAt: row.detected_at,
    resolvedAt: row.resolved_at || null,
    title: row.title,
    description: row.description,
    evidence: row.evidence,
    recommendedResponse: row.recommended_response,
  };
}

/**
 * Alert Service Adapter
 * Routes alert reads through Express API (`GET /api/alerts`) when authenticated,
 * falling back to Supabase direct query or demonstration data if backend is offline.
 */
export async function fetchAlerts(accessToken = null) {
  if (accessToken) {
    try {
      const response = await apiClient.get('/alerts', {
        params: { limit: 200 },
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (Array.isArray(response.data?.alerts)) {
        return response.data.alerts.map(mapSupabaseAlert);
      }
    } catch {
      // Fall back to direct Supabase read if Express backend is unreachable
    }
  }

  const { data, error } = await supabase
    .from('alerts')
    .select('*')
    .order('detected_at', { ascending: false });

  if (!error && Array.isArray(data) && data.length > 0) {
    return data.map(mapSupabaseAlert);
  }
  return DEMONSTRATION_ALERTS.map((a) => ({ ...a }));
}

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
 * Fetches live alerts from Supabase (`public.alerts`) with demonstration fallback.
 */
export async function fetchAlerts() {
  const { data, error } = await supabase
    .from('alerts')
    .select('*')
    .order('detected_at', { ascending: false });

  if (!error && Array.isArray(data) && data.length > 0) {
    return data.map(mapSupabaseAlert);
  }
  return DEMONSTRATION_ALERTS.map((a) => ({ ...a }));
}

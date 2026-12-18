import { supabase } from '../lib/supabaseClient';
import { DEMONSTRATION_DECISIONS } from '../data/nagpurStations';

function mapSupabaseDecision(row) {
  return {
    id: row.id,
    priority: row.priority,
    urgencyScore: Number(row.urgency_score),
    stationId: row.station_id,
    affectedLocation: row.affected_location,
    detectedCondition: row.detected_condition,
    evidence: row.evidence,
    recommendedAction: row.recommended_action,
    urgency: row.urgency,
    expectedOutcome: row.expected_outcome,
    dataReliabilityPct: Number(row.data_reliability_pct ?? 100),
    status: row.status,
    ruleBasis: row.rule_basis,
  };
}

/**
 * Decision Intelligence Engine Adapter
 * Fetches decision recommendations from Supabase (`public.decisions`) with demonstration fallback.
 */
export async function fetchDecisionRecommendations() {
  const { data, error } = await supabase
    .from('decisions')
    .select('*')
    .order('urgency_score', { ascending: false });

  if (!error && Array.isArray(data) && data.length > 0) {
    return data.map(mapSupabaseDecision);
  }
  return DEMONSTRATION_DECISIONS.map((d) => ({ ...d }));
}

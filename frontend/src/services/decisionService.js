import { DEMONSTRATION_DECISIONS } from '../data/nagpurStations';

/**
 * Decision Intelligence Engine Adapter
 * Rule-based deterministic hydrological recommendation feed.
 * Explicitly non-AI unless an external inference service is connected.
 */
export async function fetchDecisionRecommendations() {
  return DEMONSTRATION_DECISIONS.map((d) => ({ ...d }));
}

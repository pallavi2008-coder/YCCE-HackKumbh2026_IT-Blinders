import { DEMONSTRATION_ALERTS } from '../data/nagpurStations';

/**
 * Alert Service Adapter
 * Replace with GET /api/alerts and PATCH /api/alerts/:id when backend routes are added.
 */
export async function fetchAlerts() {
  return DEMONSTRATION_ALERTS.map((a) => ({ ...a }));
}

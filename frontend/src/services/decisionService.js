import { supabase } from '../lib/supabaseClient';
import { apiClient } from './apiClient';
import { DEMONSTRATION_DECISIONS } from '../data/nagpurStations';

function normalizeDbStatus(status) {
  if (status === 'In Progress') return 'In Execution';
  if (status === 'Completed') return 'Verified and Closed';
  return status;
}

export function mapSupabaseDecision(row) {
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
    status: normalizeDbStatus(row.status),
    assignedOfficer: row.assigned_officer || '',
    assignedOfficerId: row.assigned_officer_id || '',
    assignedAt: row.assigned_at || null,
    acknowledgedAt: row.acknowledged_at || null,
    startedAt: row.started_at || null,
    progressPct: Number(row.progress_pct ?? 0),
    officerRemarks: row.officer_remarks || '',
    completionReport: row.completion_report || '',
    completionSubmittedAt: row.completion_submitted_at || null,
    evidenceUrls: Array.isArray(row.evidence_urls) ? row.evidence_urls : [],
    dueAt: row.due_at || null,
    verifiedAt: row.verified_at || null,
    verificationRemarks: row.verification_remarks || '',
    overdue: Boolean(row.overdue),
    logs: Array.isArray(row.logs) ? row.logs : [],
    ruleBasis: row.rule_basis,
  };
}

/**
 * Fetches actions via the role-verified backend API when authenticated,
 * falling back to Supabase direct query or demonstration data if backend is offline.
 */
export async function fetchDecisionRecommendations(accessToken) {
  if (accessToken) {
    try {
      const response = await apiClient.get('/actions', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (Array.isArray(response.data?.actions)) {
        return response.data.actions.map(mapSupabaseDecision);
      }
    } catch {
      // Fall back to RLS-scoped direct Supabase query if backend isn't reachable
    }
  }

  const { data, error } = await supabase
    .from('decisions')
    .select('*')
    .order('urgency_score', { ascending: false });

  if (!error && Array.isArray(data)) {
    return data.map(mapSupabaseDecision);
  }
  return DEMONSTRATION_DECISIONS.map((d) => ({
    ...d,
    assignedOfficer: '',
    assignedOfficerId: '',
    progressPct: 0,
    evidenceUrls: [],
    logs: [],
  }));
}

export async function fetchActionSummary(accessToken) {
  const response = await apiClient.get('/actions/summary', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return response.data;
}

export async function performActionWorkflow(actionId, payload, accessToken) {
  const response = await apiClient.patch(`/actions/${actionId}`, payload, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return mapSupabaseDecision(response.data.action);
}

export async function createOfficialDirective(payload, accessToken) {
  const response = await apiClient.post('/actions', payload, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return mapSupabaseDecision(response.data.action);
}

export async function uploadEvidenceFile(actionId, file, accessToken) {
  const base64Data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });

  const response = await apiClient.post(
    `/actions/${actionId}/evidence`,
    {
      fileName: file.name,
      contentType: file.type || 'application/octet-stream',
      base64Data,
    },
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  return {
    evidence: response.data.evidence,
    action: mapSupabaseDecision(response.data.action),
  };
}

export async function getFreshEvidenceUrl(actionId, path, accessToken) {
  const response = await apiClient.get(`/actions/${actionId}/evidence-url`, {
    params: { path },
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return response.data.signedUrl;
}

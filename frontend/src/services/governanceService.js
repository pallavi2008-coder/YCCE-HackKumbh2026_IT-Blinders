import { apiClient } from './apiClient';

function authConfig(accessToken) {
  return accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {};
}

export async function fetchAuthContext(accessToken) {
  const res = await apiClient.get('/auth/me', authConfig(accessToken));
  return res.data;
}

export async function notifyBackendLogout(accessToken) {
  await apiClient.post('/auth/logout', {}, authConfig(accessToken)).catch(() => null);
}

export async function updateAlertStatusApi(alertId, status, accessToken) {
  const res = await apiClient.patch(`/alerts/${alertId}`, { status }, authConfig(accessToken));
  return res.data;
}

export async function fetchFieldReports(accessToken) {
  const res = await apiClient.get('/field-reports', authConfig(accessToken));
  return res.data;
}

export async function submitFieldReport(payload, accessToken) {
  const res = await apiClient.post('/field-reports', payload, authConfig(accessToken));
  return res.data;
}

export async function reviewFieldReport(reportId, payload, accessToken) {
  const res = await apiClient.patch(`/field-reports/${reportId}/review`, payload, authConfig(accessToken));
  return res.data;
}

export async function fetchPolicySummary(accessToken) {
  const res = await apiClient.get('/policy/summary', authConfig(accessToken));
  return res.data;
}

export async function fetchPolicyDocuments(accessToken) {
  const res = await apiClient.get('/policy/documents', authConfig(accessToken));
  return res.data;
}

export async function createPolicyDocument(payload, accessToken) {
  const res = await apiClient.post('/policy/documents', payload, authConfig(accessToken));
  return res.data;
}

export async function fetchAuditLogs(accessToken, limit = 80) {
  const res = await apiClient.get('/audit-logs', {
    params: { limit },
    ...authConfig(accessToken),
  });
  return res.data;
}

export async function fetchDataQualityReport(accessToken) {
  const res = await apiClient.get('/data-quality', authConfig(accessToken));
  return res.data;
}

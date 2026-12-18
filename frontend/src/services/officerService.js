import { apiClient } from './apiClient';

function authHeaders(accessToken) {
  return { Authorization: `Bearer ${accessToken}` };
}

export async function fetchMyOfficerContext(accessToken) {
  const response = await apiClient.get('/officers/me', {
    headers: authHeaders(accessToken),
  });
  return response.data;
}

export async function fetchJurisdictionOptions(accessToken) {
  const response = await apiClient.get('/officers/jurisdiction-options', {
    headers: authHeaders(accessToken),
  });
  return response.data;
}

export async function fetchOfficersList(accessToken) {
  const response = await apiClient.get('/officers', {
    headers: authHeaders(accessToken),
  });
  return response.data.officers || [];
}

export async function createOfficerAccount(payload, accessToken) {
  const response = await apiClient.post('/officers', payload, {
    headers: authHeaders(accessToken),
  });
  return response.data;
}

export async function updateOfficerAccount(officerId, payload, accessToken) {
  const response = await apiClient.patch(`/officers/${officerId}`, payload, {
    headers: authHeaders(accessToken),
  });
  return response.data;
}

export async function changeMyPassword(newPassword, accessToken) {
  const response = await apiClient.post(
    '/officers/change-password',
    { newPassword },
    { headers: authHeaders(accessToken) }
  );
  return response.data;
}

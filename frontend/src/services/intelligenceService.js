import { apiClient } from './apiClient';

function authConfig(accessToken) {
  return accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {};
}

export async function fetchDataSourcesHealth(accessToken) {
  const res = await apiClient.get('/analytics/sources-health', authConfig(accessToken));
  return res.data;
}

export async function fetchIngestionStatus(accessToken) {
  const res = await apiClient.get('/telemetry/ingestion-status', authConfig(accessToken));
  return res.data;
}

export async function fetchStationIntelligence(stationId, accessToken) {
  const res = await apiClient.get(
    `/analytics/intelligence/${encodeURIComponent(stationId)}`,
    authConfig(accessToken)
  );
  return res.data;
}

export async function fetchStationSensorQuality(stationId, accessToken) {
  const res = await apiClient.get(
    `/data-quality/station/${encodeURIComponent(stationId)}`,
    authConfig(accessToken)
  );
  return res.data;
}

export async function fetchDistrictAnomalies(accessToken, limit = 30) {
  const res = await apiClient.get('/data-quality/anomalies', {
    params: { limit },
    ...authConfig(accessToken),
  });
  return res.data;
}

export async function fetchSpatialRisk(accessToken) {
  const res = await apiClient.get('/analytics/spatial-risk', authConfig(accessToken));
  return res.data;
}

export async function fetchModelPerformance(accessToken, horizonDays = 30) {
  const res = await apiClient.get('/forecasting/model-performance', {
    params: { horizon: horizonDays, limit: 25 },
    ...authConfig(accessToken),
  });
  return res.data;
}

export async function fetchStationMultiModelForecast(stationId, horizonDays, accessToken) {
  const res = await apiClient.get(
    `/forecasting/station/${encodeURIComponent(stationId)}/compare`,
    {
      params: { horizon: horizonDays },
      ...authConfig(accessToken),
    }
  );
  return res.data;
}

export async function fetchEarlyWarnings(horizonDays, accessToken) {
  const res = await apiClient.get('/alerts/early-warnings', {
    params: { horizon: horizonDays, limit: 25 },
    ...authConfig(accessToken),
  });
  return res.data;
}

export async function fetchStationRiskAssessment(stationId, horizonDays, accessToken) {
  const res = await apiClient.get(
    `/actions/risk-assessment/${encodeURIComponent(stationId)}`,
    {
      params: { horizon: horizonDays },
      ...authConfig(accessToken),
    }
  );
  return res.data;
}

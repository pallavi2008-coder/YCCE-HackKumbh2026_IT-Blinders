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

export async function fetchDistrictAnomalies(accessToken, limit = 15) {
  const res = await apiClient.get('/data-quality/anomalies', {
    params: { limit },
    timeout: 60000,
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

// --- Module 1: Smart Data Quality Control & Ingestion ---
export async function fetchGlobalDataQuality(accessToken) {
  const res = await apiClient.get('/data-quality', authConfig(accessToken));
  return res.data;
}

export async function runSmartQcPipeline(accessToken, limit = 30) {
  const res = await apiClient.post('/data-quality/run-qc', { limit }, authConfig(accessToken));
  return res.data;
}

export async function ingestTelemetryBatch(payload, accessToken) {
  const res = await apiClient.post('/telemetry/ingest-batch', payload, authConfig(accessToken));
  return res.data;
}

// --- Module 2: Recharge & Extraction Analytics + Hydromet Adapters ---
export async function fetchDistrictRechargeExtraction(accessToken) {
  const res = await apiClient.get('/analytics/recharge-extraction', authConfig(accessToken));
  return res.data;
}

export async function fetchStationRechargeExtraction(stationId, accessToken) {
  const res = await apiClient.get(
    `/analytics/recharge-extraction/${encodeURIComponent(stationId)}`,
    authConfig(accessToken)
  );
  return res.data;
}

export async function fetchHydrometAdapters(accessToken) {
  const res = await apiClient.get('/analytics/hydromet-adapters', authConfig(accessToken));
  return res.data;
}

export async function submitExtractionAssessment(payload, accessToken) {
  const res = await apiClient.post(
    '/analytics/extraction-assessments',
    payload,
    authConfig(accessToken)
  );
  return res.data;
}

// --- Module 3: Python ML Multi-Horizon Forecasting & Anomalies ---
export async function fetchMlEngineStatus(accessToken) {
  const res = await apiClient.get('/forecasting/ml-status', {
    timeout: 60000,
    ...authConfig(accessToken),
  });
  return res.data;
}

export async function fetchStationMlForecast(stationId, horizonDays, accessToken) {
  const res = await apiClient.get(
    `/forecasting/ml/${encodeURIComponent(stationId)}`,
    {
      params: { horizon: horizonDays },
      timeout: 60000,
      ...authConfig(accessToken),
    }
  );
  return res.data;
}

// --- Module 4: Crisis Decision Escalation, Grounded KB & Outcomes ---
export async function escalateAlertToDecision(alertId, payload, accessToken) {
  const res = await apiClient.post(
    `/actions/from-alert/${encodeURIComponent(alertId)}`,
    payload || {},
    authConfig(accessToken)
  );
  return res.data;
}

export async function recordDecisionOutcome(decisionId, payload, accessToken) {
  const res = await apiClient.patch(
    `/actions/${encodeURIComponent(decisionId)}/outcome`,
    payload,
    authConfig(accessToken)
  );
  return res.data;
}

// --- Module 5: Multilingual Bhashini Translation & Binary PDF/CSV Export ---
export async function fetchSupportedLanguages(accessToken) {
  const res = await apiClient.get('/alerts/languages', authConfig(accessToken));
  return res.data;
}

export async function translateAlertMessage(payload, accessToken) {
  const res = await apiClient.post('/alerts/translate', payload, authConfig(accessToken));
  return res.data;
}

export async function downloadExportFile(endpointPath, params = {}, accessToken, fallbackFilename) {
  const res = await apiClient.get(endpointPath, {
    params,
    responseType: 'blob',
    ...authConfig(accessToken),
  });
  const blob = new Blob([res.data], {
    type: res.headers['content-type'] || 'application/octet-stream',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}

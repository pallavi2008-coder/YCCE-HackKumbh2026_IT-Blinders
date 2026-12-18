import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 25000,
  headers: {
    'Content-Type': 'application/json',
  },
});

let currentAccessToken = null;

export function setApiAuthToken(token) {
  currentAccessToken = token || null;
}

apiClient.interceptors.request.use((config) => {
  if (currentAccessToken && !config.headers?.Authorization) {
    config.headers = {
      ...(config.headers || {}),
      Authorization: `Bearer ${currentAccessToken}`,
    };
  }
  return config;
});

/**
 * Checks the existing backend `/api/health` endpoint defined in backend/src/app.js.
 * Returns { online: boolean, message: string, baseUrl: string, checkedAt: string }.
 */
export async function checkBackendHealth() {
  const checkedAt = new Date().toISOString();
  try {
    const response = await apiClient.get('/health');
    return {
      online: Boolean(response.data?.success),
      message: response.data?.message || 'API Reachable',
      baseUrl: API_BASE_URL,
      checkedAt,
    };
  } catch (error) {
    return {
      online: false,
      message: error?.message || 'Backend unavailable — operating in demonstration telemetry mode',
      baseUrl: API_BASE_URL,
      checkedAt,
    };
  }
}

export { API_BASE_URL };

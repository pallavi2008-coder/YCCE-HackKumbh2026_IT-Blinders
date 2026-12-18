import { DATA_PROVENANCE_TYPES } from "../config/rbac.js";

const OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const NAGPUR_DEFAULT_LAT = 21.1458;
const NAGPUR_DEFAULT_LNG = 79.0882;
const CACHE_TTL_MS = 15 * 60 * 1000;

const weatherCache = new Map();

function round2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/**
 * Retrieves real meteorological observations (rainfall, mean temperature, FAO ET0 evapotranspiration)
 * from the verified Open-Meteo API with TTL caching and honest UNAVAILABLE handling.
 * Never fabricates weather data if the API is unreachable.
 */
export async function fetchMeteorologicalContext({
  latitude = NAGPUR_DEFAULT_LAT,
  longitude = NAGPUR_DEFAULT_LNG,
  pastDays = 30,
  forecastDays = 7,
  forceRefresh = false,
  fetchImpl = fetch,
} = {}) {
  const lat = Number.isFinite(Number(latitude)) ? Number(latitude) : NAGPUR_DEFAULT_LAT;
  const lng = Number.isFinite(Number(longitude)) ? Number(longitude) : NAGPUR_DEFAULT_LNG;
  const safePast = Math.min(92, Math.max(7, Number(pastDays) || 30));
  const safeForecast = Math.min(16, Math.max(1, Number(forecastDays) || 7));
  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)},${safePast},${safeForecast}`;

  const cached = weatherCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.cachedAtMs < CACHE_TTL_MS) {
    return {
      ...cached.payload,
      cacheStatus: "HIT_IN_MEMORY",
    };
  }

  const retrievedAt = new Date().toISOString();
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lng),
    daily: "precipitation_sum,temperature_2m_mean,et0_fao_evapotranspiration",
    past_days: String(safePast),
    forecast_days: String(safeForecast),
    timezone: "UTC",
  });

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const response = await fetchImpl(`${OPEN_METEO_FORECAST_URL}?${params.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!response.ok) {
      throw new Error(`Open-Meteo returned HTTP ${response.status}`);
    }

    const json = await response.json();
    const times = Array.isArray(json?.daily?.time) ? json.daily.time : [];
    const precip = Array.isArray(json?.daily?.precipitation_sum)
      ? json.daily.precipitation_sum
      : [];
    const temp = Array.isArray(json?.daily?.temperature_2m_mean)
      ? json.daily.temperature_2m_mean
      : [];
    const et0 = Array.isArray(json?.daily?.et0_fao_evapotranspiration)
      ? json.daily.et0_fao_evapotranspiration
      : [];

    const todayStr = new Date().toISOString().slice(0, 10);
    const daily = times.map((date, idx) => ({
      date,
      isForecast: date > todayStr,
      rainfallMm: precip[idx] !== null && precip[idx] !== undefined ? Number(precip[idx]) : null,
      temperatureC: temp[idx] !== null && temp[idx] !== undefined ? Number(temp[idx]) : null,
      et0Mm: et0[idx] !== null && et0[idx] !== undefined ? Number(et0[idx]) : null,
    }));

    const observedDays = daily.filter((d) => !d.isForecast && d.rainfallMm !== null);
    const last7 = observedDays.slice(-7);
    const last30 = observedDays.slice(-30);
    const prev7 = observedDays.slice(-14, -7);

    const rainfall7dMm = round2(last7.reduce((s, d) => s + (d.rainfallMm || 0), 0));
    const rainfall30dMm = round2(last30.reduce((s, d) => s + (d.rainfallMm || 0), 0));
    const prev7dMm = round2(prev7.reduce((s, d) => s + (d.rainfallMm || 0), 0));
    const avgTemp7dC = last7.length
      ? round2(last7.reduce((s, d) => s + (d.temperatureC || 0), 0) / last7.length)
      : null;
    const avgEt07dMm = last7.length
      ? round2(last7.reduce((s, d) => s + (d.et0Mm || 0), 0) / last7.length)
      : null;

    const precipitationTrend =
      rainfall7dMm > prev7dMm + 5
        ? "Increasing"
        : rainfall7dMm + 5 < prev7dMm
          ? "Decreasing"
          : "Stable / Dry";

    const payload = {
      available: true,
      provenance: {
        dataSourceType: DATA_PROVENANCE_TYPES.LIVE_EXTERNAL,
        source: "Open-Meteo Forecast API (open-meteo.com)",
        retrievedAt,
        coordinates: { latitude: lat, longitude: lng },
        persistedToDatabase: false,
        persistenceNote:
          "Cached in memory (15 min TTL). Durable storage in public.meteorological_observations awaits foundation_migration.sql.",
      },
      summary: {
        observedDaysCount: observedDays.length,
        rainfall7dMm,
        rainfall30dMm,
        precipitationTrend,
        avgTemp7dC,
        avgEt07dMm,
        units: {
          rainfall: "mm",
          temperature: "°C",
          et0: "mm/day",
        },
      },
      daily,
    };

    weatherCache.set(cacheKey, { cachedAtMs: Date.now(), payload });
    return { ...payload, cacheStatus: "LIVE_FETCHED" };
  } catch (err) {
    return {
      available: false,
      provenance: {
        dataSourceType: DATA_PROVENANCE_TYPES.UNAVAILABLE,
        source: "Open-Meteo Forecast API (open-meteo.com)",
        retrievedAt,
        coordinates: { latitude: lat, longitude: lng },
        error: err.message || "Meteorological source unreachable.",
        persistedToDatabase: false,
      },
      summary: null,
      daily: [],
      cacheStatus: "UNAVAILABLE",
    };
  }
}

export function clearMeteorologicalCache() {
  weatherCache.clear();
}

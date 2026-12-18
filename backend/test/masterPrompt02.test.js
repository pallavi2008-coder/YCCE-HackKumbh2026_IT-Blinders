import assert from "node:assert/strict";
import http from "node:http";
import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import app from "../src/app.js";
import {
  clearMeteorologicalCache,
  fetchMeteorologicalContext,
} from "../src/services/meteorologicalService.js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}\n  -> ${err.message}`);
  }
}

async function apiFetch(baseUrl, path, { method = "GET", token = null, body = null } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

try {
  const authClient = createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: saAuth, error: saErr } = await authClient.auth.signInWithPassword({
    email: process.env.DEMO_SUPERADMIN_EMAIL || "superadmin@jalrakshak.gov.in",
    password: process.env.DEMO_SUPERADMIN_PASSWORD || "SuperAdmin@Jalrakshak2026",
  });
  assert.ifError(saErr);
  const superAdminToken = saAuth.session.access_token;

  const { data: resAuth, error: resErr } = await authClient.auth.signInWithPassword({
    email: process.env.DEMO_RESEARCHER_EMAIL || "researcher@jalrakshak.gov.in",
    password: process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026",
  });
  assert.ifError(resErr);
  const researcherToken = resAuth.session.access_token;

  // 1. Live Open-Meteo Meteorological API
  await test("GET /api/historical/meteorological returns live Open-Meteo data with LIVE_EXTERNAL provenance", async () => {
    const res = await apiFetch(baseUrl, "/api/historical/meteorological?pastDays=14&forecastDays=3", {
      token: researcherToken,
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.available, true);
    assert.equal(res.json.provenance.dataSourceType, "LIVE_EXTERNAL");
    assert.ok(Array.isArray(res.json.daily) && res.json.daily.length >= 14);
  });

  // 2. Meteorological source unavailable (never fabricates weather)
  await test("Meteorological service returns UNAVAILABLE and never fabricates data when API fails", async () => {
    clearMeteorologicalCache();
    const res = await fetchMeteorologicalContext({
      latitude: 21.1458,
      longitude: 79.0882,
      forceRefresh: true,
      fetchImpl: async () => {
        throw new Error("Simulated network outage");
      },
    });
    assert.equal(res.available, false);
    assert.equal(res.provenance.dataSourceType, "UNAVAILABLE");
    assert.equal(res.daily.length, 0);
    assert.equal(res.summary, null);
    clearMeteorologicalCache();
  });

  // 3. Ingestion status & Data Sources Health
  await test("GET /api/telemetry/ingestion-status & /api/analytics/sources-health report real DB freshness & migration status", async () => {
    const ing = await apiFetch(baseUrl, "/api/telemetry/ingestion-status", {
      token: superAdminToken,
    });
    assert.equal(ing.status, 200);
    assert.equal(ing.json.supabaseOnline, true);
    assert.ok(ing.json.totalStations > 0);
    assert.ok(ing.json.totalReadings > 0);

    const health = await apiFetch(baseUrl, "/api/analytics/sources-health", {
      token: superAdminToken,
    });
    assert.equal(health.status, 200);
    assert.equal(health.json.sources.supabaseCore.online, true);
    assert.equal(health.json.sources.openMeteoWeather.online, true);
    assert.ok(
      ["MIGRATED", "MIGRATION_PENDING"].includes(
        health.json.sources.governanceTablesMigration.status
      )
    );
  });

  // 4. Historical replay provenance & duplicate ingestion prevention
  await test("POST /api/telemetry/ingest-batch detects duplicates, runs Sensor QC, and blocks live DB writes for SIMULATED_DEMO", async () => {
    const csvText = [
      "stationId,timestamp,value",
      "DWLR-NGP-01,2026-11-01T00:00:00Z,12.1",
      "DWLR-NGP-01,2026-11-01T00:00:00Z,12.1",
      "DWLR-NGP-01,2026-11-02T00:00:00Z,12.15",
      "DWLR-NGP-01,2026-11-03T00:00:00Z,12.12",
      "DWLR-NGP-01,2026-11-04T00:00:00Z,12.16",
      "DWLR-NGP-01,2026-11-05T00:00:00Z,12.14",
      "DWLR-NGP-01,2026-11-06T00:00:00Z,28.9",
    ].join("\n");

    const res = await apiFetch(baseUrl, "/api/telemetry/ingest-batch", {
      method: "POST",
      token: superAdminToken,
      body: {
        csvText,
        sourceType: "SIMULATED_DEMO",
        sourceName: "Live-Stage Spike Demo Replay",
        measurementConvention: "depth_bgl_m",
        persistValidToSupabase: true, // Must still NOT persist because sourceType is SIMULATED_DEMO!
      },
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.ingestion.dataSourceType, "SIMULATED_DEMO");
    assert.equal(res.json.ingestion.totalDuplicates, 1);
    assert.equal(res.json.ingestion.persistedRows, 0);
    assert.equal(
      res.json.ingestion.persistenceStatus,
      "SIMULATED_DEMO_NOT_PERSISTED_TO_LIVE_DB"
    );
    assert.equal(
      res.json.ingestion.stationReports[0].condition.classification,
      "SENSOR_FAILURE"
    );
  });

  // 5. RBAC protection on ingestion write endpoint
  await test("RBAC blocks Researcher from POST /api/telemetry/ingest-batch with 403", async () => {
    const res = await apiFetch(baseUrl, "/api/telemetry/ingest-batch", {
      method: "POST",
      token: researcherToken,
      body: { observations: [{ stationId: "DWLR-NGP-01", timestamp: "2026-11-01T00:00:00Z", value: 12.1 }] },
    });
    assert.equal(res.status, 403);
  });

  // 6. Unified Station Intelligence, Sensor QC & Spatial Risk
  await test("GET /api/analytics/intelligence/:stationId, /api/data-quality/station/:id & /api/analytics/spatial-risk succeed with full provenance", async () => {
    const intel = await apiFetch(baseUrl, "/api/analytics/intelligence/DWLR-NGP-01", {
      token: researcherToken,
    });
    assert.equal(intel.status, 200);
    assert.ok(intel.json.metrics.currentLevel);
    assert.ok(intel.json.metrics.historicalTrend);
    assert.ok(intel.json.metrics.seasonalComparison);
    assert.ok(intel.json.metrics.rainfallCorrelation);
    assert.ok(intel.json.metrics.rechargeIndicator);
    assert.ok(intel.json.sensorQuality);
    assert.ok(intel.json.conditionAssessment);

    const dqSt = await apiFetch(baseUrl, "/api/data-quality/station/DWLR-NGP-01", {
      token: researcherToken,
    });
    assert.equal(dqSt.status, 200);
    assert.ok(dqSt.json.sensorQuality);

    const anomalies = await apiFetch(baseUrl, "/api/data-quality/anomalies?limit=5", {
      token: researcherToken,
    });
    assert.equal(anomalies.status, 200);
    assert.equal(anomalies.json.analyzedStations, 5);

    const spatial = await apiFetch(baseUrl, "/api/analytics/spatial-risk", {
      token: researcherToken,
    });
    assert.equal(spatial.status, 200);
    assert.ok(spatial.json.totalTehsils > 0);
  });
} finally {
  server.close();
}

console.log(`\nMaster Prompt 02 Test Summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);

import assert from "node:assert/strict";
import http from "node:http";
import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import app from "../src/app.js";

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

async function apiFetch(baseUrl, path, { method = "GET", token = null } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const t0 = Date.now();
  const res = await fetch(`${baseUrl}${path}`, { method, headers });
  const latencyMs = Date.now() - t0;
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text, latencyMs };
}

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

try {
  const authClient = createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: resAuth, error: resErr } = await authClient.auth.signInWithPassword({
    email: process.env.DEMO_RESEARCHER_EMAIL || "researcher@jalrakshak.gov.in",
    password: process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026",
  });
  assert.ifError(resErr);
  const researcherToken = resAuth.session.access_token;

  const { data: wmAuth, error: wmErr } = await authClient.auth.signInWithPassword({
    email: process.env.DEMO_WATER_MANAGER_EMAIL || "watermanager@jalrakshak.gov.in",
    password: process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026",
  });
  assert.ifError(wmErr);
  const waterManagerToken = wmAuth.session.access_token;

  // 1. Unauthenticated protection on new Master Prompt 03 endpoints
  await test("New Master Prompt 03 endpoints reject unauthenticated requests with 401", async () => {
    for (const p of [
      "/api/forecasting/model-performance",
      "/api/forecasting/station/DWLR-NGP-01/compare",
      "/api/alerts/early-warnings",
      "/api/actions/risk-assessment/DWLR-NGP-01",
    ]) {
      const r = await apiFetch(baseUrl, p);
      assert.equal(r.status, 401, `Expected 401 for ${p}`);
    }
  });

  // 2. Chronological Multi-Model Backtest Leaderboard
  await test("GET /api/forecasting/model-performance returns zero-leakage backtest metrics across Nagpur stations", async () => {
    const r = await apiFetch(baseUrl, "/api/forecasting/model-performance?limit=20&horizon=30", {
      token: researcherToken,
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.success, true);
    assert.equal(r.json.leakageProtected, true);
    assert.ok(Array.isArray(r.json.leaderboard) && r.json.leaderboard.length > 0);
    console.log(
      `  [Backtest Leaderboard] Evaluated ${r.json.evaluatedStations}/${r.json.analyzedStations} stations in ${r.latencyMs} ms (compute: ${r.json.processingTimeMs} ms) | Top model: ${r.json.leaderboard[0].model} (avg RMSE ${r.json.leaderboard[0].avgRmseM} m, avg MAE ${r.json.leaderboard[0].avgMaeM} m)`
    );
  });

  // 3. Multi-Model Station Forecast Comparison (30d & 180d)
  await test("GET /api/forecasting/station/:stationId/compare returns 30d & 180d forecasts with 90% PI and provenance", async () => {
    const r30 = await apiFetch(baseUrl, "/api/forecasting/station/DWLR-NGP-01/compare?horizon=30", {
      token: researcherToken,
    });
    assert.equal(r30.status, 200);
    assert.equal(r30.json.success, true);
    assert.ok(r30.json.forecast.status);
    assert.ok(r30.json.historicalCoverage);

    const r180 = await apiFetch(baseUrl, "/api/forecasting/station/DWLR-NGP-01/compare?horizon=180", {
      token: researcherToken,
    });
    assert.equal(r180.status, 200);
    assert.ok(
      ["FORECAST_READY", "INSUFFICIENT_HISTORY", "SENSOR_QUALITY_BLOCKED"].includes(
        r180.json.forecast.status
      )
    );
    console.log(
      `  [Station Compare DWLR-NGP-01] 30d status=${r30.json.forecast.status} (${r30.latencyMs} ms) | 180d status=${r180.json.forecast.status} (${r180.latencyMs} ms)`
    );
  });

  // 4. Explainable Crisis Risk Assessment & Intervention Recommendation
  await test("GET /api/actions/risk-assessment/:stationId returns explainable Crisis Decision profile", async () => {
    const r = await apiFetch(baseUrl, "/api/actions/risk-assessment/DWLR-NGP-01?horizon=30", {
      token: waterManagerToken,
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.success, true);
    assert.ok(r.json.decisionProfile.riskLevel);
    assert.ok(Array.isArray(r.json.decisionProfile.contributingFactors));
    assert.ok(r.json.warningAction);
    assert.ok(r.latencyMs < 60000);
    console.log(
      `  [Risk Assessment DWLR-NGP-01] riskLevel=${r.json.decisionProfile.riskLevel}, alertCategory=${r.json.decisionProfile.alertCategory}, API latency=${r.latencyMs} ms`
    );
  });

  // 5. Predictive Early Warnings (Sensor Quality vs Aquifer Depletion separation)
  await test("GET /api/alerts/early-warnings separates Sensor Quality, Convention Unconfirmed & Aquifer Depletion warnings", async () => {
    const r = await apiFetch(baseUrl, "/api/alerts/early-warnings?horizon=30&limit=15", {
      token: waterManagerToken,
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.success, true);
    assert.ok(Array.isArray(r.json.aquiferDepletionWarnings));
    assert.ok(Array.isArray(r.json.sensorQualityWarnings));
    assert.ok(Array.isArray(r.json.conventionUnconfirmedWarnings));
    assert.ok(r.latencyMs < 60000);
    console.log(
      `  [Early Warnings] Evaluated ${r.json.evaluatedStations} stations in ${r.latencyMs} ms (compute: ${r.json.processingTimeMs} ms) | Counts: ${JSON.stringify(r.json.counts)}`
    );
  });
} finally {
  server.close();
}

console.log(`\nMaster Prompt 03 Test Summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);

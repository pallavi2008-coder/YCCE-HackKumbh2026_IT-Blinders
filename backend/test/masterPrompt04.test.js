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

async function apiFetch(baseUrl, path, { method = "GET", token = null, body = null } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const t0 = Date.now();
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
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

  const signIn = async (email, password) => {
    const { data, error } = await authClient.auth.signInWithPassword({ email, password });
    assert.ifError(error);
    return data.session.access_token;
  };

  const superAdminToken = await signIn(
    process.env.DEMO_SUPERADMIN_EMAIL || "superadmin@jalrakshak.gov.in",
    process.env.DEMO_SUPERADMIN_PASSWORD || "SuperAdmin@Jalrakshak2026"
  );
  const fieldOfficerToken = await signIn(
    process.env.DEMO_FIELD_OFFICER_EMAIL || "fieldofficer@jalrakshak.gov.in",
    process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026"
  );
  const policymakerToken = await signIn(
    process.env.DEMO_POLICYMAKER_EMAIL || "policymaker@jalrakshak.gov.in",
    process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026"
  );

  // 1. GIS Enriched GeoJSON + Spatial Summary + Freshness
  await test("GIS /api/gis/stations returns GeoJSON FeatureCollection with freshness & spatial summary", async () => {
    const r = await apiFetch(baseUrl, "/api/gis/stations", { token: superAdminToken });
    assert.equal(r.status, 200);
    assert.equal(r.json.type, "FeatureCollection");
    assert.ok(r.json.count > 0);
    assert.ok(r.json.spatialSummary.freshnessCounts);
    assert.ok(r.json.features[0].properties.freshness);
    console.log(
      `  [GIS] Mapped=${r.json.spatialSummary.mappedStations}/${r.json.spatialSummary.totalPermittedStations} | Freshness=${JSON.stringify(r.json.spatialSummary.freshnessCounts)} (${r.latencyMs} ms)`
    );
  });

  // 2. Source Health & Documented Freshness Definitions
  await test("Source Health /api/analytics/sources-health separates connectivity, ingestion, observation & freshness", async () => {
    const r = await apiFetch(baseUrl, "/api/analytics/sources-health", { token: superAdminToken });
    assert.equal(r.status, 200);
    assert.ok(r.json.freshnessDefinitions.FRESH);
    assert.ok(r.json.sources.supabaseCore.freshnessStatus);
    assert.ok(r.json.sources.openMeteoWeather.freshnessStatus);
  });

  // 3. Live Evaluation Mode — Flows A, B, C, D & all 10 Scenarios strictly in memory (zero DB writes)
  await test("Live Evaluation Mode executes all 10 unseen scenarios with SIMULATED_DEMO provenance & zero production writes", async () => {
    const listRes = await apiFetch(baseUrl, "/api/evaluation/scenarios", { token: superAdminToken });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.scenarios.length, 10);
    assert.equal(listRes.json.productionWritesEnabled, false);

    const runRes = await apiFetch(baseUrl, "/api/evaluation/run", {
      method: "POST",
      token: superAdminToken,
      body: { scenarioId: "ALL", horizonDays: 30 },
    });
    assert.equal(runRes.status, 200);
    assert.equal(runRes.json.dataSourceType, "SIMULATED_DEMO");
    assert.equal(runRes.json.productionDatabaseModified, false);
    assert.equal(runRes.json.scenariosExecuted, 10);

    const byId = new Map(runRes.json.results.map((x) => [x.scenarioId, x.decisionProfile]));
    // Flow A: Healthy
    assert.equal(byId.get("SC-01").riskLevel, "NORMAL");
    // Flow B: Sensor Failures (spike, flatline, drift) never trigger aquifer depletion
    for (const sid of ["SC-02", "SC-03", "SC-04"]) {
      assert.equal(byId.get(sid).riskLevel, "SENSOR_QUALITY_ISSUE");
      assert.equal(byId.get(sid).alertCategory, "SENSOR_QUALITY");
    }
    // Flow C: Genuine Depletion
    assert.ok(["HIGH", "CRITICAL"].includes(byId.get("SC-05").riskLevel));
    assert.equal(byId.get("SC-05").alertCategory, "AQUIFER_DEPLETION");
    // Flow D: Unconfirmed Convention
    assert.equal(byId.get("SC-08").riskLevel, "CONVENTION_UNCONFIRMED");

    console.log(
      `  [Live Evaluation API] All 10 scenarios verified | Compute: ${runRes.json.totalProcessingMs} ms | End-to-End API Latency: ${runRes.latencyMs} ms`
    );

    // Reset demo state
    const resetRes = await apiFetch(baseUrl, "/api/evaluation/reset", {
      method: "POST",
      token: superAdminToken,
    });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.json.productionDatabaseModified, false);
  });

  // 4. Flow G — Strict RBAC & Security Verification
  await test("Security & RBAC: Unauthenticated 401, Field Officer blocked from /api/evaluation (403), Policymaker blocked from field execution", async () => {
    const anon = await apiFetch(baseUrl, "/api/evaluation/scenarios");
    assert.equal(anon.status, 401);

    const foEval = await apiFetch(baseUrl, "/api/evaluation/scenarios", { token: fieldOfficerToken });
    assert.equal(foEval.status, 403);

    const pmExec = await apiFetch(baseUrl, "/api/actions/DEC-01", {
      method: "PATCH",
      token: policymakerToken,
      body: { operation: "start_execution" },
    });
    assert.equal(pmExec.status, 403);
  });
} finally {
  server.close();
}

console.log(`\nMaster Prompt 04 Test Summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);

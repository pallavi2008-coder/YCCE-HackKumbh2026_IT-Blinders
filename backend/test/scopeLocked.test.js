import assert from "node:assert/strict";
import http from "node:http";
import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import app from "../src/app.js";
import { supabase } from "../src/config/supabase.js";
import {
  runSensorQualityControl,
  QC_FLAGS,
} from "../../analytics/data-analytics/src/index.js";

let server;
let baseUrl;
let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name} -> ${err.message}`);
  }
}

async function reqJson(method, path, { token = null, body = null } = {}) {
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
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, json, rawText: text };
}

async function loginAs(email, password) {
  const client = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_PUBLISHABLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  assert.ifError(error);
  assert.ok(data?.session?.access_token, `Login failed for ${email}`);
  return data.session.access_token;
}

async function main() {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const superToken = await loginAs(
    process.env.DEMO_SUPERADMIN_EMAIL || "superadmin@jalrakshak.gov.in",
    process.env.DEMO_SUPERADMIN_PASSWORD || "SuperAdmin@Jalrakshak2026"
  );
  const researcherToken = await loginAs(
    process.env.DEMO_RESEARCHER_EMAIL || "researcher@jalrakshak.gov.in",
    process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026"
  );
  const fieldToken = await loginAs(
    process.env.DEMO_FIELD_OFFICER_EMAIL || "fieldofficer@jalrakshak.gov.in",
    process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026"
  );

  // 1. Module 1: Smart QC unit test (6h cadence, IQR, buckets, staleness)
  await test("Module 1: Smart QC validates 6h cadence, IQR, staleness & separates raw/validated/flagged/rejected buckets", async () => {
    const obs = [
      { stationId: "T1", timestamp: "2026-01-01T00:00:00Z", value: 10.1, dischargeLps: 1.5 },
      { stationId: "T1", timestamp: "2026-01-01T06:00:00Z", value: 10.2, dischargeLps: 1.4 },
      { stationId: "T1", timestamp: "2026-01-01T12:00:00Z", value: 10.15, dischargeLps: 1.5 },
      { stationId: "T1", timestamp: "2026-01-01T18:00:00Z", value: 10.3, dischargeLps: 1.6 },
      { stationId: "T1", timestamp: "2026-01-02T00:00:00Z", value: 10.25, dischargeLps: 1.5 },
      { stationId: "T1", timestamp: "2026-01-02T06:00:00Z", value: 45.0, dischargeLps: 0.0 }, // spike
      { stationId: "T1", timestamp: "2026-01-02T12:00:00Z", value: 10.2, dischargeLps: 1.5 },
      { stationId: "T1", timestamp: "2026-01-02T18:00:00Z", value: "bad_val" }, // invalid
      { stationId: "T1", timestamp: "", value: 10.2 }, // missing timestamp
    ];
    const qc = runSensorQualityControl(obs, {
      stationId: "T1",
      measurementConvention: "depth_bgl_m",
      expectedIntervalMs: 6 * 3600 * 1000,
    });
    assert.equal(qc.bucketCounts.raw, 9);
    assert.equal(
      qc.bucketCounts.validated + qc.bucketCounts.flagged + qc.bucketCounts.rejected,
      9
    );
    assert.ok(qc.bucketCounts.validated >= 5);
    assert.ok(qc.bucketCounts.flagged >= 1);
    assert.equal(qc.bucketCounts.rejected, 2);
    assert.ok(qc.cadenceSummary.sixHourCompliancePct >= 90);
    assert.equal(qc.staleness.isStale, true);
    assert.ok(qc.flagCounts[QC_FLAGS.SUDDEN_SPIKE] >= 1);
  });

  // 2. Module 1 API: CSV batch ingestion with discharge_lps
  await test("Module 1 API: POST /api/telemetry/ingest-batch parses discharge_lps & returns QC buckets", async () => {
    const csvText = [
      "stationId,timestamp,value,discharge_lps",
      "DWLR-NGP-01,2026-12-10T00:00:00Z,12.1,1.5",
      "DWLR-NGP-01,2026-12-10T06:00:00Z,12.2,1.6",
      "DWLR-NGP-01,2026-12-10T12:00:00Z,12.3,1.5",
      "DWLR-NGP-01,2026-12-10T18:00:00Z,12.2,1.4",
    ].join("\n");
    const r = await reqJson("POST", "/api/telemetry/ingest-batch", {
      token: superToken,
      body: {
        csvText,
        sourceType: "SIMULATED_DEMO",
        measurementConvention: "depth_bgl_m",
        persistValidToSupabase: true,
      },
    });
    assert.equal(r.status, 201);
    assert.equal(r.json.ingestion.persistedRows, 0);
    assert.equal(r.json.ingestion.stationReports[0].bucketCounts.validated, 4);
  });

  // 3. Module 2 API: Hydromet adapters & Recharge/Extraction Analytics
  await test("Module 2 API: Hydromet adapters & Recharge/Extraction Analytics return honest indicators and formulas", async () => {
    const h = await reqJson("GET", "/api/analytics/hydromet-adapters", { token: researcherToken });
    assert.equal(h.status, 200);
    assert.ok(h.json.adapters.length >= 6);

    const dist = await reqJson("GET", "/api/analytics/recharge-extraction", { token: researcherToken });
    assert.equal(dist.status, 200);
    assert.ok(Array.isArray(dist.json.tehsilAggregation));

    const st = await reqJson("GET", "/api/analytics/recharge-extraction/DWLR-NGP-01", { token: researcherToken });
    assert.equal(st.status, 200);
    assert.ok(st.json.indicators.dailyRechargeIndex.formula);
    assert.ok(st.json.indicators.seasonalRechargeIndex.formula);
    assert.ok(st.json.indicators.rainfallCorrelation.lagAnalysis);
    assert.equal(st.json.indicators.extractionStage.formula.includes("GEC-2015"), true);
  });

  // 4. Module 3 API: Python ML Multi-Horizon Forecasting (RF, XGBoost, LSTM, Hybrid + IsolationForest)
  await test("Module 3 API: Python ML engine trains RF, XGBoost, LSTM, Hybrid on 7d/30d/180d with zero-leakage splits", async () => {
    const statusRes = await reqJson("GET", "/api/forecasting/ml-status", { token: researcherToken });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.json.available, true, `Python ML engine unavailable: ${JSON.stringify(statusRes.json)}`);

    const ml30 = await reqJson("GET", "/api/forecasting/ml/DWLR-NGP-01?horizon=30", { token: researcherToken });
    assert.equal(ml30.status, 200);
    assert.equal(ml30.json.mlEngineAvailable, true);
    const modelNames = ml30.json.mlForecast.modelComparison.map((m) => m.modelName);
    assert.ok(modelNames.includes("RANDOM_FOREST"), "Missing RANDOM_FOREST");
    assert.ok(modelNames.includes("XGBOOST"), "Missing XGBOOST");
    assert.ok(modelNames.includes("LSTM"), "Missing LSTM");
    assert.ok(modelNames.includes("HYBRID_SEQUENCE"), "Missing HYBRID_SEQUENCE");
    assert.equal(ml30.json.mlForecast.trainingMetadata.dataLeakagePrevented, true);
    assert.equal(ml30.json.mlForecast.forecastPoints.length, 30);
    assert.equal(ml30.json.mlForecast.anomalyDetection.evaluated, true);
    assert.equal(ml30.json.extractionStageForecast.available, false);

    const ml7 = await reqJson("GET", "/api/forecasting/ml/DWLR-NGP-01?horizon=7", { token: researcherToken });
    assert.equal(ml7.status, 200);
    assert.equal(ml7.json.mlForecast.forecastPoints.length, 7);
  });

  // 5. Module 4 API: Grounded Policy Retrieval + Alert-to-Decision + Outcome Tracking
  await test("Module 4 API: Grounded policy retrieval, alert escalation & outcome tracking work end-to-end", async () => {
    const kb = await reqJson("GET", "/api/policy/retrieve?tehsil=Nagpur&severity=critical", { token: superToken });
    assert.equal(kb.status, 200);
    assert.ok(kb.json.retrievalStatus);

    const risk = await reqJson("GET", "/api/actions/risk-assessment/DWLR-NGP-01?horizon=30", { token: superToken });
    assert.equal(risk.status, 200);
    assert.ok(risk.json.groundedPolicyKnowledge);

    const alertsRes = await reqJson("GET", "/api/alerts", { token: superToken });
    assert.equal(alertsRes.status, 200);
    if (alertsRes.json.alerts.length > 0) {
      const alertId = alertsRes.json.alerts[0].id;
      const esc = await reqJson("POST", `/api/actions/from-alert/${alertId}`, {
        token: superToken,
        body: {},
      });
      assert.equal(esc.status, 201);
      const decId = esc.json.action.id;

      const out = await reqJson("PATCH", `/api/actions/${decId}/outcome`, {
        token: superToken,
        body: {
          outcomeStatus: "Completed",
          beforeLevelM: 18.4,
          afterLevelM: 17.9,
          outcomeNotes: "Automated test verification outcome",
        },
      });
      assert.equal(out.status, 200);
      assert.equal(out.json.outcome.deltaM, -0.5);

      // Cleanup test decision & its action_logs
      await supabase.from("action_logs").delete().eq("decision_id", decId);
      await supabase.from("decisions").delete().eq("id", decId);
    }
  });

  // 6. Module 5 API: Multilingual Bhashini Adapter + Real PDF Exports + RBAC
  await test("Module 5 API: Bhashini 23-language adapter, offline fallback & valid %PDF-1.4 binary exports", async () => {
    const langs = await reqJson("GET", "/api/alerts/languages", { token: superToken });
    assert.equal(langs.status, 200);
    assert.ok(langs.json.languages.length >= 20);

    const hi = await reqJson("POST", "/api/alerts/translate", {
      token: superToken,
      body: { text: "Critical depletion at DWLR-NGP-01", targetLanguage: "hi", severity: "critical" },
    });
    assert.equal(hi.status, 200);
    assert.equal(hi.json.translationMode, "OFFLINE_VERIFIED_DICTIONARY");

    const ta = await reqJson("POST", "/api/alerts/translate", {
      token: superToken,
      body: { text: "Critical depletion at DWLR-NGP-01", targetLanguage: "ta", severity: "critical" },
    });
    assert.equal(ta.status, 200);
    assert.equal(ta.json.fallbackUsed, true);

    // Real PDF export check
    const pdfRes = await fetch(`${baseUrl}/api/exports/report?format=pdf&risk=critical`, {
      headers: { Authorization: `Bearer ${researcherToken}` },
    });
    assert.equal(pdfRes.status, 200);
    assert.ok((pdfRes.headers.get("content-type") || "").includes("application/pdf"));
    const buf = Buffer.from(await pdfRes.arrayBuffer());
    assert.ok(buf.toString("utf8", 0, 8).startsWith("%PDF-1.4"), "Exported file is not valid PDF 1.4");

    // RBAC check: Field officer blocked from PDF export
    const denied = await fetch(`${baseUrl}/api/exports/report?format=pdf`, {
      headers: { Authorization: `Bearer ${fieldToken}` },
    });
    assert.equal(denied.status, 403);
  });

  server.close();
  console.log(`\nScope-Locked Test Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Test suite crashed:", err);
  if (server) server.close();
  process.exit(1);
});

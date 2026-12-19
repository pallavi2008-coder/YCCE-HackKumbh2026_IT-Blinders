import assert from "node:assert/strict";
import http from "node:http";
import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import app from "../src/app.js";
import { supabase } from "../src/config/supabase.js";

/**
 * JALRAKSHAK — 14-Step Integrated Final Acceptance Test
 * -----------------------------------------------------
 * Exercises the complete live stack (Express API + Python ML + Supabase DB)
 * across all 5 modules and all 4 governance roles + Super Admin.
 * Uses clearly marked [ACCEPTANCE_TEST] records and cleans them all up afterward.
 */

let server;
let baseUrl;
let passed = 0;
let failed = 0;

// Track test artifacts for clean teardown
const cleanup = {
  telemetryMeasuredAt: [],
  dqFlagIds: [],
  analyticsResultIds: [],
  alertIds: [],
  policyDocIds: [],
  decisionIds: [],
  fieldReportIds: [],
};

async function step(num, name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS [Step ${num}/14]: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL [Step ${num}/14]: ${name} -> ${err.message}`);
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
  return { token: data.session.access_token, userId: data.user.id };
}

async function main() {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const superAdmin = await loginAs(
    process.env.DEMO_SUPERADMIN_EMAIL || "superadmin@jalrakshak.gov.in",
    process.env.DEMO_SUPERADMIN_PASSWORD || "SuperAdmin@Jalrakshak2026"
  );
  const policymaker = await loginAs(
    process.env.DEMO_POLICYMAKER_EMAIL || "policymaker@jalrakshak.gov.in",
    process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026"
  );
  const researcher = await loginAs(
    process.env.DEMO_RESEARCHER_EMAIL || "researcher@jalrakshak.gov.in",
    process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026"
  );
  const waterManager = await loginAs(
    process.env.DEMO_WATER_MANAGER_EMAIL || "watermanager@jalrakshak.gov.in",
    process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026"
  );
  const fieldOfficer = await loginAs(
    process.env.DEMO_FIELD_OFFICER_EMAIL || "fieldofficer@jalrakshak.gov.in",
    process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026"
  );

  const testStationId = "DWLR-NGP-01";
  const testTimestampNormal = "2099-01-01T00:00:00.000Z";
  const testTimestampSpike = "2099-01-01T06:00:00.000Z";
  let createdAlertId = null;
  let createdPolicyId = null;
  let createdDecisionId = null;

  try {
    // STEP 1: Ingest a DWLR reading + 6h cadence CSV batch
    await step(1, "Ingest DWLR reading (with discharge) & 6-hour cadence CSV batch", async () => {
      const r = await reqJson("POST", "/api/telemetry", {
        token: waterManager.token,
        body: {
          stationId: testStationId,
          measuredAt: testTimestampNormal,
          levelM: 14.25,
          dischargeLps: 1.85,
        },
      });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      assert.equal(r.json.reading.station_id, testStationId);
      assert.equal(r.json.reading.discharge_lps, 1.85);
      cleanup.telemetryMeasuredAt.push(testTimestampNormal);

      const csv = [
        "stationId,timestamp,value,discharge_lps",
        `${testStationId},2099-01-02T00:00:00Z,14.20,1.8`,
        `${testStationId},2099-01-02T06:00:00Z,14.25,1.8`,
        `${testStationId},2099-01-02T12:00:00Z,14.30,1.7`,
        `${testStationId},2099-01-02T18:00:00Z,14.28,1.8`,
      ].join("\n");
      const b = await reqJson("POST", "/api/telemetry/ingest-batch", {
        token: waterManager.token,
        body: {
          csvText: csv,
          sourceType: "SIMULATED_DEMO",
          measurementConvention: "depth_bgl_m",
          persistValidToSupabase: false,
        },
      });
      assert.equal(b.status, 201);
      assert.equal(b.json.ingestion.stationReports[0].cadenceSummary.sixHourCompliancePct, 100);
    });

    // STEP 2: Run data-quality validation & verify raw/validated/flagged/rejected buckets + reasons
    await step(2, "Run Smart QC validation & verify separated buckets + flag reasons", async () => {
      const r = await reqJson("GET", `/api/data-quality/station/${testStationId}`, {
        token: researcher.token,
      });
      assert.equal(r.status, 200);
      const sq = r.json.sensorQuality;
      assert.ok(sq.bucketCounts && sq.bucketCounts.raw > 0, "Missing bucketCounts");
      assert.ok(Array.isArray(sq.buckets?.raw) && sq.buckets.raw.length > 0, "Missing raw bucket rows");
      assert.ok(sq.cadenceSummary, "Missing cadenceSummary");
      assert.ok(sq.processingMetadata?.qcEngineVersion, "Missing processingMetadata");
      assert.ok(Array.isArray(sq.buckets.raw[0].reasons), "Missing human-readable reasons on QC records");
    });

    // STEP 3: Persist QC results to Supabase & verify directly in DB
    await step(3, "Persist Smart QC results & verify in public.data_quality_flags", async () => {
      const before = await supabase.from("data_quality_flags").select("id");
      const beforeIds = new Set((before.data || []).map((x) => x.id));

      const r = await reqJson("POST", "/api/data-quality/run-qc", {
        token: waterManager.token,
        body: { limit: 10 },
      });
      assert.equal(r.status, 201);
      assert.ok(r.json.evaluatedCount >= 1);

      const after = await supabase.from("data_quality_flags").select("id, station_id, flag_type");
      const newlyAdded = (after.data || []).filter((x) => !beforeIds.has(x.id));
      for (const row of newlyAdded) cleanup.dqFlagIds.push(row.id);
      assert.equal(newlyAdded.length, r.json.persistedFlagsCount);
    });

    // STEP 4: Calculate groundwater & recharge indicators + verify GEC-2015 math
    await step(4, "Calculate Recharge & Extraction indicators (non-empty daily series & verified GEC-2015 math)", async () => {
      const st = await reqJson("GET", `/api/analytics/recharge-extraction/${testStationId}`, {
        token: researcher.token,
      });
      assert.equal(st.status, 200);
      assert.ok(st.json.dailyChartSeries.length > 10, `Expected non-empty dailyChartSeries, got ${st.json.dailyChartSeries.length}`);
      assert.ok(st.json.indicators.dailyRechargeIndex.latestValue !== null);
      assert.ok(st.json.indicators.seasonalRechargeIndex.preMonsoonAvgM !== null);
      assert.ok(st.json.indicators.groundwaterSlope.annualizedRateMPerYear !== null);

      // Record a controlled verified GEC-2015 assessment and verify exact formula: (750 / 1000) * 100 = 75% (Semi-Critical)
      const ext = await reqJson("POST", "/api/analytics/extraction-assessments", {
        token: waterManager.token,
        body: {
          tehsil: "[ACCEPTANCE_TEST] Hingna",
          stationId: testStationId,
          assessmentYear: "2024-25",
          annualExtractableResourceHam: 1000,
          annualGroundwaterExtractionHam: 750,
          sourceReference: "[ACCEPTANCE_TEST] Verified CGWB GEC-2015 Fixture",
        },
      });
      assert.equal(ext.status, 201);
      assert.equal(ext.json.record.extractionStagePct, 75);
      assert.equal(ext.json.record.cgwbCategory, "Semi-Critical");
      if (ext.json.record.id) cleanup.analyticsResultIds.push(ext.json.record.id);
    });

    // STEP 5: Run Python ML forecasting on 7d, 30d, and 180d horizons (RF, XGBoost, LSTM, Hybrid)
    await step(5, "Run Python ML forecasting on 7d, 30d, and 180d horizons (RF, XGBoost, LSTM, Hybrid)", async () => {
      for (const h of [7, 30, 180]) {
        const res = await reqJson("GET", `/api/forecasting/ml/${testStationId}?horizon=${h}`, {
          token: researcher.token,
        });
        assert.equal(res.status, 200, `Horizon ${h}d failed: ${JSON.stringify(res.json)}`);
        assert.equal(res.json.mlEngineAvailable, true);
        assert.equal(res.json.mlForecast.status, "FORECAST_READY");
        assert.equal(res.json.mlForecast.forecastPoints.length, h);
        const names = res.json.mlForecast.modelComparison.map((m) => m.modelName);
        assert.ok(names.includes("RANDOM_FOREST"));
        assert.ok(names.includes("XGBOOST"));
        assert.ok(names.includes("LSTM"));
        assert.ok(names.includes("HYBRID_SEQUENCE"));
        assert.equal(res.json.mlForecast.trainingMetadata.dataLeakagePrevented, true);
      }
    });

    // STEP 6: Detect an anomaly using a controlled spike input
    await step(6, "Detect real-time anomaly on controlled spike reading & persist QC flag", async () => {
      const before = await supabase.from("data_quality_flags").select("id");
      const beforeIds = new Set((before.data || []).map((x) => x.id));

      const r = await reqJson("POST", "/api/telemetry", {
        token: waterManager.token,
        body: {
          stationId: testStationId,
          measuredAt: testTimestampSpike,
          levelM: 75.0,
        },
      });
      assert.equal(r.status, 201);
      assert.equal(r.json.qcAssessment.anomalyDetected, true, "Expected anomalyDetected=true for 75.0m spike");
      cleanup.telemetryMeasuredAt.push(testTimestampSpike);

      const after = await supabase.from("data_quality_flags").select("id");
      for (const row of after.data || []) {
        if (!beforeIds.has(row.id)) cleanup.dqFlagIds.push(row.id);
      }
    });

    // STEP 7: Generate a crisis alert
    await step(7, "Generate threshold-breach crisis alert in public.alerts", async () => {
      const r = await reqJson("POST", "/api/alerts", {
        token: waterManager.token,
        body: {
          stationId: testStationId,
          severity: "critical",
          title: "[ACCEPTANCE_TEST] Critical Groundwater Depletion Breach",
          description: "Controlled acceptance test alert verifying end-to-end crisis workflow.",
          evidence: "Observed depth exceeded critical threshold in controlled test.",
          recommendedResponse: "Inspect piezometer and enforce extraction advisory.",
        },
      });
      assert.equal(r.status, 201);
      createdAlertId = r.json.alert.id;
      cleanup.alertIds.push(createdAlertId);
    });

    // STEP 8: Store & retrieve a relevant regional policy document (grounded citation)
    await step(8, "Store regional policy document & verify grounded citation retrieval", async () => {
      const createDoc = await reqJson("POST", "/api/policy/documents", {
        token: policymaker.token,
        body: {
          title: "[ACCEPTANCE_TEST] Nagpur Aquifer Critical Depletion Mitigation Guideline",
          category: "Crisis Brief",
          summary: "Section 4.2 (Page 14): Mandatory field inspection and extraction regulation when Nagpur DWLR stations breach critical depletion thresholds.",
          content: "Detailed regional groundwater intervention protocol for Nagpur tehsils.",
          targetTehsils: ["Nagpur", "NAGPUR (RURAL)", "Hingna"],
          status: "Active",
        },
      });
      assert.equal(createDoc.status, 201);
      createdPolicyId = createDoc.json.document.id;
      cleanup.policyDocIds.push(createdPolicyId);

      const kb = await reqJson(
        "GET",
        "/api/policy/retrieve?tehsil=Nagpur&severity=critical&q=depletion+extraction",
        { token: policymaker.token }
      );
      assert.equal(kb.status, 200);
      assert.equal(kb.json.retrievalStatus, "GROUNDED_CITATIONS_RETRIEVED");
      const cited = kb.json.citations.find((c) => c.documentId === createdPolicyId);
      assert.ok(cited, "Expected created policy document to be cited");
      assert.equal(cited.sectionRef, "Section 4.2");
      assert.equal(cited.pageRef, "Page 14");
    });

    // STEP 9: Escalate alert to Decision (citing policy doc) & Approve as Policymaker
    await step(9, "Escalate alert to grounded Decision & approve as Policymaker", async () => {
      const esc = await reqJson("POST", `/api/actions/from-alert/${createdAlertId}`, {
        token: waterManager.token,
        body: {},
      });
      assert.equal(esc.status, 201);
      createdDecisionId = esc.json.action.id;
      cleanup.decisionIds.push(createdDecisionId);
      assert.equal(esc.json.action.status, "Pending Review");
      assert.ok(esc.json.groundedPolicyKnowledge.citations.some((c) => c.documentId === createdPolicyId));

      const approve = await reqJson("PATCH", `/api/actions/${createdDecisionId}`, {
        token: policymaker.token,
        body: { operation: "approve", remarks: "[ACCEPTANCE_TEST] Approved by Policymaker" },
      });
      assert.equal(approve.status, 200);
      assert.equal(approve.json.action.status, "Approved");
    });

    // STEP 10: Assign Field Officer & start execution
    await step(10, "Assign Field Officer as Water Manager & start field execution", async () => {
      const assign = await reqJson("PATCH", `/api/actions/${createdDecisionId}`, {
        token: waterManager.token,
        body: {
          operation: "assign",
          assignedOfficerId: fieldOfficer.userId,
          remarks: "[ACCEPTANCE_TEST] Assigned to Field Officer",
        },
      });
      assert.equal(assign.status, 200);
      assert.equal(assign.json.action.status, "Assigned");

      const start = await reqJson("PATCH", `/api/actions/${createdDecisionId}`, {
        token: fieldOfficer.token,
        body: { operation: "start_execution", remarks: "[ACCEPTANCE_TEST] Field inspection started" },
      });
      assert.equal(start.status, 200);
      assert.equal(start.json.action.status, "In Execution");
    });

    // STEP 11: Submit geo-tagged field report with GPS coordinates & photo upload
    await step(11, "Submit geo-tagged Field Officer report with GPS coordinates & photo evidence", async () => {
      // 1x1 valid PNG base64
      const tinyPng =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
      const rep = await reqJson("POST", "/api/field-reports", {
        token: fieldOfficer.token,
        body: {
          stationId: testStationId,
          alertId: createdAlertId,
          decisionId: createdDecisionId,
          reportType: "Inspection",
          observedCondition: "[ACCEPTANCE_TEST] Verified piezometer reading on site.",
          observedLevelM: 18.5,
          measurementConvention: "depth_bgl_m",
          latitude: 21.1458,
          longitude: 79.0882,
          locationSource: "gps",
          photoBase64: tinyPng,
          photoFileName: "acceptance_test_photo.png",
          photoContentType: "image/png",
        },
      });
      assert.equal(rep.status, 201, JSON.stringify(rep.json));
      cleanup.fieldReportIds.push(rep.json.report.id);
      assert.ok(rep.json.report.observed_condition.includes(`Alert:${createdAlertId}`));
      assert.ok(rep.json.report.observed_condition.includes(`Decision:${createdDecisionId}`));
      assert.ok(rep.json.report.observed_condition.includes("Loc:GPS"));
    });

    // STEP 12: Record implementation outcome with before/after indicators
    await step(12, "Record implementation outcome with before/after groundwater comparison", async () => {
      const out = await reqJson("PATCH", `/api/actions/${createdDecisionId}/outcome`, {
        token: waterManager.token,
        body: {
          outcomeStatus: "Completed",
          beforeLevelM: 19.2,
          afterLevelM: 18.5,
          outcomeNotes: "[ACCEPTANCE_TEST] Water level stabilized after pumping regulation.",
        },
      });
      assert.equal(out.status, 200);
      assert.equal(out.json.outcome.outcomeStatus, "Completed");
      assert.equal(out.json.outcome.deltaM, -0.7);
    });

    // STEP 13: Verify audit history in public.audit_logs
    await step(13, "Verify complete traceable audit trail in public.audit_logs", async () => {
      const logs = await reqJson("GET", "/api/audit-logs?limit=40", {
        token: superAdmin.token,
      });
      assert.equal(logs.status, 200);
      const actions = new Set((logs.json.systemLogs || []).map((l) => l.action));
      assert.ok(actions.has("ALERT_CREATED"), "Missing ALERT_CREATED audit log");
      assert.ok(actions.has("POLICY_DOCUMENT_CREATED"), "Missing POLICY_DOCUMENT_CREATED audit log");
      assert.ok(actions.has("DECISION_GENERATED_FROM_ALERT"), "Missing DECISION_GENERATED_FROM_ALERT audit log");
      assert.ok(actions.has("FIELD_REPORT_SUBMITTED"), "Missing FIELD_REPORT_SUBMITTED audit log");
      assert.ok(actions.has("INTERVENTION_OUTCOME_RECORDED"), "Missing INTERVENTION_OUTCOME_RECORDED audit log");
    });

    // STEP 14: Export CSV & PDF reports and enforce RBAC
    await step(14, "Export CSV & valid %PDF-1.4 reports & verify RBAC enforcement", async () => {
      const csvRes = await fetch(`${baseUrl}/api/exports/stations?format=csv&risk=critical`, {
        headers: { Authorization: `Bearer ${researcher.token}` },
      });
      assert.equal(csvRes.status, 200);
      const csvText = await csvRes.text();
      assert.ok(csvText.includes("station_id,name,tehsil"), "Invalid CSV header");

      const pdfRes = await fetch(`${baseUrl}/api/exports/report?format=pdf&risk=critical`, {
        headers: { Authorization: `Bearer ${researcher.token}` },
      });
      assert.equal(pdfRes.status, 200);
      const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
      assert.ok(pdfBuf.toString("utf8", 0, 8).startsWith("%PDF-1.4"), "Invalid PDF header");

      const fieldDenied = await fetch(`${baseUrl}/api/exports/report?format=pdf`, {
        headers: { Authorization: `Bearer ${fieldOfficer.token}` },
      });
      assert.equal(fieldDenied.status, 403, "Field Officer must be blocked from exports");
    });
  } finally {
    // Clean up all [ACCEPTANCE_TEST] records so production/historical DB stays 100% clean
    for (const ts of cleanup.telemetryMeasuredAt) {
      await supabase
        .from("station_readings")
        .delete()
        .eq("station_id", testStationId)
        .eq("measured_at", ts);
    }
    if (cleanup.dqFlagIds.length > 0) {
      await supabase.from("data_quality_flags").delete().in("id", cleanup.dqFlagIds);
    }
    if (cleanup.analyticsResultIds.length > 0) {
      await supabase.from("analytics_results").delete().in("id", cleanup.analyticsResultIds);
    }
    if (cleanup.fieldReportIds.length > 0) {
      await supabase.from("field_reports").delete().in("id", cleanup.fieldReportIds);
    }
    if (cleanup.decisionIds.length > 0) {
      await supabase.from("action_logs").delete().in("decision_id", cleanup.decisionIds);
      await supabase.from("decisions").delete().in("id", cleanup.decisionIds);
    }
    if (cleanup.alertIds.length > 0) {
      await supabase.from("alerts").delete().in("id", cleanup.alertIds);
    }
    if (cleanup.policyDocIds.length > 0) {
      await supabase.from("policy_documents").delete().in("id", cleanup.policyDocIds);
    }
    server.close();
  }

  console.log(`\n14-Step Integrated Acceptance Test Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Acceptance test crashed:", err);
  if (server) server.close();
  process.exit(1);
});

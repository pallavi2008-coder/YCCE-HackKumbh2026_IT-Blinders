import assert from "node:assert/strict";
import "dotenv/config";
import { checkSupabaseHealth, hasServiceRoleKey, supabase } from "../config/supabase.js";

const CORE_TABLES = [
  "stations",
  "station_readings",
  "alerts",
  "decisions",
  "officer_profiles",
  "officer_jurisdictions",
  "action_logs",
  "station_forecasts",
];

const GOVERNANCE_TABLES = [
  "historical_observations",
  "meteorological_observations",
  "data_quality_flags",
  "analytics_results",
  "field_reports",
  "audit_logs",
  "policy_documents",
];

const EXPECTED_ROLES = [
  "super_admin",
  "admin",
  "policymaker",
  "researcher",
  "water_manager",
  "field_officer",
];

let passed = 0;
let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name} -> ${err.message}`);
  }
}

async function main() {
  if (!supabase || !hasServiceRoleKey) {
    console.error("FAIL: Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in backend/.env");
    process.exit(1);
  }

  await check("Supabase connectivity check", async () => {
    const h = await checkSupabaseHealth();
    assert.equal(h.online, true, h.message);
  });

  await check("Core tables readable (stations, station_readings, alerts, decisions, officers)", async () => {
    for (const table of CORE_TABLES) {
      const { count, error } = await supabase.from(table).select("*", { count: "exact", head: true });
      assert.ifError(error);
      console.log(`  [core] ${table}: ${count} rows`);
    }
  });

  await check("Existing stations & station_readings contain real data", async () => {
    const { data: st, error: stErr } = await supabase.from("stations").select("id, name").limit(1);
    assert.ifError(stErr);
    assert.ok(st && st.length > 0, "stations table is empty");

    const { data: rd, error: rdErr } = await supabase
      .from("station_readings")
      .select("station_id, measured_at, level_m")
      .limit(1);
    assert.ifError(rdErr);
    assert.ok(rd && rd.length > 0, "station_readings table is empty");
  });

  await check("All 7 governance foundation tables exist and are readable", async () => {
    const missing = [];
    for (const table of GOVERNANCE_TABLES) {
      const { error } = await supabase.from(table).select("id").limit(1);
      if (error) missing.push(`${table} (${error.message})`);
    }
    assert.equal(missing.length, 0, `Missing governance tables: ${missing.join("; ")}`);
  });

  await check("All 6 governance roles exist in Supabase Auth", async () => {
    const { data, error } = await supabase.auth.admin.listUsers();
    assert.ifError(error);
    const presentRoles = new Set((data?.users || []).map((u) => u.app_metadata?.role).filter(Boolean));
    const missingRoles = EXPECTED_ROLES.filter((r) => !presentRoles.has(r));
    assert.equal(missingRoles.length, 0, `Missing Auth roles: ${missingRoles.join(", ")}`);
  });

  await check("All 6 governance roles have officer_profiles records", async () => {
    const { data, error } = await supabase.from("officer_profiles").select("role, status");
    assert.ifError(error);
    const presentRoles = new Set((data || []).map((p) => p.role));
    const missingRoles = EXPECTED_ROLES.filter((r) => !presentRoles.has(r));
    assert.equal(missingRoles.length, 0, `Missing officer_profiles roles: ${missingRoles.join(", ")}`);
  });

  await check("Isolated test fixture insert/read/cleanup on audit_logs & policy_documents", async () => {
    const testDocId = `POL-TEST-${Date.now()}`;
    const { data: insertedDoc, error: docInsErr } = await supabase
      .from("policy_documents")
      .insert({
        id: testDocId,
        title: "Automated Verification Fixture",
        category: "Research Note",
        summary: "Temporary verification record — cleaned up automatically.",
        status: "Draft",
      })
      .select()
      .single();
    assert.ifError(docInsErr);
    assert.equal(insertedDoc.id, testDocId);

    const { error: docDelErr } = await supabase.from("policy_documents").delete().eq("id", testDocId);
    assert.ifError(docDelErr);

    const testAction = `VERIFY_FIXTURE_${Date.now()}`;
    const { data: insertedLog, error: logInsErr } = await supabase
      .from("audit_logs")
      .insert({
        actor_role: "super_admin",
        action: testAction,
        resource_type: "verification_fixture",
        status_code: 200,
      })
      .select()
      .single();
    assert.ifError(logInsErr);
    assert.equal(insertedLog.action, testAction);

    const { error: logDelErr } = await supabase.from("audit_logs").delete().eq("id", insertedLog.id);
    assert.ifError(logDelErr);
  });

  console.log(`\nDatabase Verification Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Verification crashed:", err.message);
  process.exit(1);
});

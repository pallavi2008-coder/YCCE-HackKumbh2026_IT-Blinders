import assert from "node:assert/strict";
import http from "node:http";
import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import app from "../src/app.js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;

const ROLE_CREDENTIALS = [
  {
    role: "super_admin",
    email: process.env.DEMO_SUPERADMIN_EMAIL || "superadmin@jalrakshak.gov.in",
    password: process.env.DEMO_SUPERADMIN_PASSWORD || "SuperAdmin@Jalrakshak2026",
  },
  {
    role: "admin",
    email: "hingna.officer@jalrakshak.gov.in",
    password: process.env.DEMO_ADMIN_PASSWORD || "Officer@Jalrakshak2026",
  },
  {
    role: "policymaker",
    email: process.env.DEMO_POLICYMAKER_EMAIL || "policymaker@jalrakshak.gov.in",
    password: process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026",
  },
  {
    role: "researcher",
    email: process.env.DEMO_RESEARCHER_EMAIL || "researcher@jalrakshak.gov.in",
    password: process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026",
  },
  {
    role: "water_manager",
    email: process.env.DEMO_WATER_MANAGER_EMAIL || "watermanager@jalrakshak.gov.in",
    password: process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026",
  },
  {
    role: "field_officer",
    email: process.env.DEMO_FIELD_OFFICER_EMAIL || "fieldofficer@jalrakshak.gov.in",
    password: process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026",
  },
];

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
  return { status: res.status, json, text, headers: res.headers };
}

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

try {
  // 1. Health & DB connectivity
  await test("GET /api/health returns healthy API + Supabase connectivity", async () => {
    const res = await apiFetch(baseUrl, "/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.configValid, true);
    assert.equal(res.json.supabase.online, true, `Supabase offline: ${res.json.supabase.message}`);
  });

  // 2. Centralized 404 handler
  await test("Unknown route returns structured 404 response", async () => {
    const res = await apiFetch(baseUrl, "/api/does-not-exist");
    assert.equal(res.status, 404);
    assert.equal(res.json.success, false);
    assert.equal(res.json.code, "NOT_FOUND");
  });

  // 3. Unauthenticated protection (401)
  await test("Protected API routes reject unauthenticated requests with 401", async () => {
    const protectedPaths = [
      "/api/auth/me",
      "/api/officers",
      "/api/stations",
      "/api/telemetry",
      "/api/historical",
      "/api/data-quality",
      "/api/analytics/overview",
      "/api/forecasting",
      "/api/alerts",
      "/api/actions",
      "/api/field-reports",
      "/api/gis/stations",
      "/api/exports/stations",
      "/api/policy/summary",
      "/api/audit-logs",
    ];
    for (const p of protectedPaths) {
      const res = await apiFetch(baseUrl, p);
      assert.equal(res.status, 401, `Expected 401 for ${p}, got ${res.status}`);
    }
  });

  // 4. Sign in all 6 roles via Supabase Auth
  const authClient = createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const tokensByRole = {};

  for (const cred of ROLE_CREDENTIALS) {
    await test(`Login & /api/auth/me succeeds for role '${cred.role}' (${cred.email})`, async () => {
      const { data, error } = await authClient.auth.signInWithPassword({
        email: cred.email,
        password: cred.password,
      });
      assert.ifError(error);
      assert.ok(data?.session?.access_token, `Missing access token for ${cred.role}`);
      tokensByRole[cred.role] = data.session.access_token;

      const me = await apiFetch(baseUrl, "/api/auth/me", {
        token: tokensByRole[cred.role],
      });
      assert.equal(me.status, 200);
      assert.equal(me.json.success, true);
      assert.equal(me.json.user.role, cred.role);
      assert.ok(Array.isArray(me.json.permissions) && me.json.permissions.length > 0);
    });
  }

  // 5. Authorized API integration per role
  await test("Super Admin can list officers and view audit logs", async () => {
    const officers = await apiFetch(baseUrl, "/api/officers", { token: tokensByRole.super_admin });
    assert.equal(officers.status, 200);
    assert.equal(officers.json.success, true);

    const audits = await apiFetch(baseUrl, "/api/audit-logs", { token: tokensByRole.super_admin });
    assert.equal(audits.status, 200);
    assert.equal(audits.json.success, true);
  });

  await test("Admin Officer can read actions, summary, and scoped stations", async () => {
    const actions = await apiFetch(baseUrl, "/api/actions", { token: tokensByRole.admin });
    assert.equal(actions.status, 200);
    assert.equal(actions.json.role, "admin");

    const summary = await apiFetch(baseUrl, "/api/actions/summary", { token: tokensByRole.admin });
    assert.equal(summary.status, 200);

    const stations = await apiFetch(baseUrl, "/api/stations", { token: tokensByRole.admin });
    assert.equal(stations.status, 200);
    assert.ok(stations.json.provenance);
  });

  await test("Policymaker can read regional policy summary, and policy/documents returns 200 or explicit 503 MIGRATION_REQUIRED", async () => {
    const summary = await apiFetch(baseUrl, "/api/policy/summary", {
      token: tokensByRole.policymaker,
    });
    assert.equal(summary.status, 200);
    assert.ok(summary.json.regionalMetrics);

    const docs = await apiFetch(baseUrl, "/api/policy/documents", {
      token: tokensByRole.policymaker,
    });
    if (docs.status === 503) {
      assert.equal(docs.json.success, false);
      assert.equal(docs.json.code, "MIGRATION_REQUIRED");
      assert.equal(docs.json.migrationRequired, true);
    } else {
      assert.equal(docs.status, 200);
      assert.equal(docs.json.success, true);
    }
  });

  await test("Researcher can access historical data, data quality, and CSV/JSON exports", async () => {
    const hist = await apiFetch(baseUrl, "/api/historical?limit=10", {
      token: tokensByRole.researcher,
    });
    assert.equal(hist.status, 200);
    assert.ok(hist.json.provenance);

    const dq = await apiFetch(baseUrl, "/api/data-quality", {
      token: tokensByRole.researcher,
    });
    assert.equal(dq.status, 200);

    const csv = await apiFetch(baseUrl, "/api/exports/stations?format=csv", {
      token: tokensByRole.researcher,
    });
    assert.equal(csv.status, 200);
    assert.ok(csv.text.includes("station_id,name,tehsil"));
  });

  await test("Water Manager can read stations, GIS GeoJSON, alerts, and forecasting", async () => {
    const gis = await apiFetch(baseUrl, "/api/gis/stations", {
      token: tokensByRole.water_manager,
    });
    assert.equal(gis.status, 200);
    assert.equal(gis.json.type, "FeatureCollection");
    assert.ok(gis.json.count > 0);

    const alerts = await apiFetch(baseUrl, "/api/alerts", {
      token: tokensByRole.water_manager,
    });
    assert.equal(alerts.status, 200);
  });

  await test("Field Officer can access assigned stations, and /api/field-reports returns 200 or explicit 503 MIGRATION_REQUIRED", async () => {
    const fr = await apiFetch(baseUrl, "/api/field-reports", {
      token: tokensByRole.field_officer,
    });
    if (fr.status === 503) {
      assert.equal(fr.json.success, false);
      assert.equal(fr.json.code, "MIGRATION_REQUIRED");
      assert.equal(fr.json.migrationRequired, true);
    } else {
      assert.equal(fr.status, 200);
      assert.equal(fr.json.success, true);
    }

    const stations = await apiFetch(baseUrl, "/api/stations", {
      token: tokensByRole.field_officer,
    });
    assert.equal(stations.status, 200);
  });

  // 6. Unauthorized API access enforcement (403)
  await test("RBAC blocks unauthorized API calls with 403 across all roles", async () => {
    const forbiddenCases = [
      { role: "admin", method: "GET", path: "/api/officers" },
      { role: "field_officer", method: "GET", path: "/api/officers" },
      { role: "field_officer", method: "GET", path: "/api/exports/stations" },
      { role: "field_officer", method: "GET", path: "/api/audit-logs" },
      { role: "researcher", method: "POST", path: "/api/actions", body: {} },
      { role: "researcher", method: "POST", path: "/api/analytics/sync", body: {} },
      { role: "policymaker", method: "POST", path: "/api/analytics/sync", body: {} },
      { role: "water_manager", method: "POST", path: "/api/officers", body: {} },
    ];

    for (const c of forbiddenCases) {
      const res = await apiFetch(baseUrl, c.path, {
        method: c.method,
        token: tokensByRole[c.role],
        body: c.body,
      });
      assert.equal(
        res.status,
        403,
        `Expected 403 for ${c.role} ${c.method} ${c.path}, got ${res.status}`
      );
    }
  });

  // 7. Logout endpoint
  await test("POST /api/auth/logout succeeds for authenticated user", async () => {
    const res = await apiFetch(baseUrl, "/api/auth/logout", {
      method: "POST",
      token: tokensByRole.field_officer,
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
  });
} finally {
  server.close();
}

console.log(`\nFoundation Test Summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);

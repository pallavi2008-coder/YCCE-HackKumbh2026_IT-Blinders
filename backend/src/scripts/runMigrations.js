import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import { supabase, hasServiceRoleKey } from "../config/supabase.js";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_FILE = path.resolve(CURRENT_DIR, "../../supabase/foundation_migration.sql");

const EXPECTED_TABLES = [
  "historical_observations",
  "meteorological_observations",
  "data_quality_flags",
  "analytics_results",
  "field_reports",
  "audit_logs",
  "policy_documents",
];

function extractProjectRef(supabaseUrl) {
  try {
    const host = new URL(supabaseUrl).hostname;
    return host.split(".")[0] || null;
  } catch {
    return null;
  }
}

async function checkTableStatus() {
  const status = {};
  for (const table of EXPECTED_TABLES) {
    const { error } = await supabase.from(table).select("id").limit(1);
    status[table] = !error;
  }
  return status;
}

async function runViaManagementApi(projectRef, accessToken, sql) {
  const endpoint = `https://api.supabase.com/v1/projects/${projectRef}/database/query`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: sql }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Supabase Management API returned HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
  return res.json();
}

async function main() {
  if (!supabase || !hasServiceRoleKey) {
    console.error("BLOCKED: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in backend/.env.");
    process.exit(1);
  }

  if (!fs.existsSync(MIGRATION_FILE)) {
    console.error(`ERROR: Migration file not found at ${MIGRATION_FILE}`);
    process.exit(1);
  }

  console.log("Checking current database table status...");
  const beforeStatus = await checkTableStatus();
  const missingBefore = EXPECTED_TABLES.filter((t) => !beforeStatus[t]);

  if (missingBefore.length === 0) {
    console.log("SKIPPED: All 7 foundation governance tables already exist in Supabase.");
    console.log("Verified tables:", EXPECTED_TABLES.join(", "));
    process.exit(0);
  }

  console.log(`Missing tables (${missingBefore.length}/${EXPECTED_TABLES.length}): ${missingBefore.join(", ")}`);

  const accessToken = process.env.SUPABASE_ACCESS_TOKEN || "";
  const projectRef = extractProjectRef(process.env.SUPABASE_URL);

  if (!accessToken) {
    console.error("\nBLOCKED: Automated DDL execution requires an authenticated migration credential.");
    console.error("  - Missing env var : SUPABASE_ACCESS_TOKEN (Personal Access Token from https://supabase.com/dashboard/account/tokens)");
    console.error("  - Alternative     : Install the Supabase plugin or run `npx supabase login && npx supabase link --project-ref <ref>`");
    console.error("  - Note            : SUPABASE_SERVICE_ROLE_KEY only authorizes PostgREST DML (SELECT/INSERT/UPDATE/DELETE), not PostgreSQL DDL (CREATE/ALTER TABLE).");
    console.error("\nOnce SUPABASE_ACCESS_TOKEN is set in backend/.env (or your shell), run:");
    console.error("  cd backend && npm run db:migrate && npm run seed:auth && npm run db:verify");
    process.exit(2);
  }

  if (!projectRef) {
    console.error("BLOCKED: Could not extract Supabase project ref from SUPABASE_URL.");
    process.exit(1);
  }

  const sql = fs.readFileSync(MIGRATION_FILE, "utf8");
  console.log(`Applying foundation_migration.sql to project '${projectRef}' via Supabase Management API...`);
  await runViaManagementApi(projectRef, accessToken, sql);

  // Trigger PostgREST schema cache reload so new tables are immediately queryable via API
  await runViaManagementApi(projectRef, accessToken, "NOTIFY pgrst, 'reload schema';").catch(() => null);

  // Small pause for PostgREST schema cache refresh
  await new Promise((r) => setTimeout(r, 1500));

  const afterStatus = await checkTableStatus();
  const stillMissing = EXPECTED_TABLES.filter((t) => !afterStatus[t]);

  if (stillMissing.length > 0) {
    console.error(`PARTIAL: Migration ran, but PostgREST did not yet confirm: ${stillMissing.join(", ")}`);
    process.exit(1);
  }

  console.log("SUCCESS: foundation_migration.sql applied and all 7 governance tables verified!");
}

main().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});

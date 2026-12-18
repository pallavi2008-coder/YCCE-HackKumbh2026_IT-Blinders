import "dotenv/config";
import { hasServiceRoleKey, supabase } from "../config/supabase.js";

if (!supabase || !hasServiceRoleKey) {
  console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in backend/.env");
  process.exit(1);
}

const ACCOUNTS = [
  {
    email: process.env.DEMO_SUPERADMIN_EMAIL || "superadmin@jalrakshak.gov.in",
    password: process.env.DEMO_SUPERADMIN_PASSWORD || "SuperAdmin@Jalrakshak2026",
    role: "super_admin",
    fullName: "District Collector / Super Admin",
    designation: "District Groundwater Authority",
    department: "GSDA & District Administration, Nagpur",
    jurisdictions: [{ area_type: "tehsil", area_name: "Nagpur District (All)" }],
  },
  {
    email: "hingna.officer@jalrakshak.gov.in",
    password: process.env.DEMO_ADMIN_PASSWORD || "Officer@Jalrakshak2026",
    role: "admin",
    fullName: "Hingna & Nagpur Rural Officer",
    designation: "Sub-Divisional Hydrogeologist",
    department: "GSDA Nagpur Rural Cell",
    jurisdictions: [
      { area_type: "tehsil", area_name: "NAGPUR (RURAL)" },
      { area_type: "tehsil", area_name: "Nagpur" },
      { area_type: "station", area_name: "Ajangaon Bk", station_id: "DWLR-NGP-01" },
    ],
  },
  {
    email: "kamptee.officer@jalrakshak.gov.in",
    password: process.env.DEMO_ADMIN_PASSWORD || "Officer@Jalrakshak2026",
    role: "admin",
    fullName: "Kamptee & Mouda Officer",
    designation: "Assistant Groundwater Officer",
    department: "GSDA Kamptee Sub-Division",
    jurisdictions: [
      { area_type: "tehsil", area_name: "KAMPTEE" },
      { area_type: "tehsil", area_name: "MOUDA" },
    ],
  },
  {
    email: "kalmeshwar.officer@jalrakshak.gov.in",
    password: process.env.DEMO_ADMIN_PASSWORD || "Officer@Jalrakshak2026",
    role: "admin",
    fullName: "Kalmeshwar & Katol Officer",
    designation: "Field Water Resource Officer",
    department: "GSDA West Nagpur Division",
    jurisdictions: [
      { area_type: "tehsil", area_name: "KALAMESHWAR" },
      { area_type: "tehsil", area_name: "KATOL" },
    ],
  },
  {
    email: "umred.officer@jalrakshak.gov.in",
    password: process.env.DEMO_ADMIN_PASSWORD || "Officer@Jalrakshak2026",
    role: "admin",
    fullName: "Umred, Ramtek & Bhiwapur Officer",
    designation: "Field Water Resource Officer",
    department: "GSDA East Nagpur Division",
    jurisdictions: [
      { area_type: "tehsil", area_name: "UMRED" },
      { area_type: "tehsil", area_name: "RAMTEK" },
      { area_type: "tehsil", area_name: "BHIWAPUR" },
    ],
  },
  // Four official SDG-04 Governance Roles
  {
    email: process.env.DEMO_POLICYMAKER_EMAIL || "policymaker@jalrakshak.gov.in",
    password: process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026",
    role: "policymaker",
    fullName: "State Groundwater Policy Director",
    designation: "Regional Water Policy Advisor",
    department: "Water Supply & Sanitation Dept., Maharashtra",
    jurisdictions: [{ area_type: "tehsil", area_name: "Nagpur District (All)" }],
  },
  {
    email: process.env.DEMO_RESEARCHER_EMAIL || "researcher@jalrakshak.gov.in",
    password: process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026",
    role: "researcher",
    fullName: "Dr. A. Deshmukh (Hydrogeology Research)",
    designation: "Senior Hydrogeology Researcher",
    department: "NEERI / CGWB Nagpur Research Cell",
    jurisdictions: [{ area_type: "tehsil", area_name: "Nagpur District (All)" }],
  },
  {
    email: process.env.DEMO_WATER_MANAGER_EMAIL || "watermanager@jalrakshak.gov.in",
    password: process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026",
    role: "water_manager",
    fullName: "Nagpur Basin Water Resource Manager",
    designation: "Executive Water Resource Manager",
    department: "GSDA Nagpur Operations Center",
    jurisdictions: [{ area_type: "tehsil", area_name: "Nagpur District (All)" }],
  },
  {
    email: process.env.DEMO_FIELD_OFFICER_EMAIL || "fieldofficer@jalrakshak.gov.in",
    password: process.env.DEMO_GOVERNANCE_PASSWORD || "Governance@Jalrakshak2026",
    role: "field_officer",
    fullName: "Hingna-Butibori Field Inspection Officer",
    designation: "Junior Hydrogeologist (Field)",
    department: "GSDA Nagpur Field Unit",
    jurisdictions: [
      { area_type: "tehsil", area_name: "Hingna" },
      { area_type: "tehsil", area_name: "Nagpur Rural" },
      { area_type: "station", area_name: "Hingna MIDC Industrial Well", station_id: "DWLR-NGP-01" },
    ],
  },
];

const { data: listData, error: listError } = await supabase.auth.admin.listUsers();
if (listError) {
  console.error("Failed to list auth users:", listError.message);
  process.exit(1);
}

for (const acc of ACCOUNTS) {
  const existing = listData.users.find(
    (u) => u.email?.toLowerCase() === acc.email.toLowerCase()
  );

  let userId = existing?.id;
  if (existing) {
    const { error } = await supabase.auth.admin.updateUserById(existing.id, {
      password: acc.password,
      email_confirm: true,
      ban_duration: "none",
      app_metadata: { role: acc.role },
      user_metadata: { full_name: acc.fullName },
    });
    if (error) {
      console.error(`Auth update failed for ${acc.email}:`, error.message);
      continue;
    }
    console.log(`Updated Auth (${acc.role}): ${acc.email}`);
  } else {
    const { data: created, error } = await supabase.auth.admin.createUser({
      email: acc.email,
      password: acc.password,
      email_confirm: true,
      app_metadata: { role: acc.role },
      user_metadata: { full_name: acc.fullName },
    });
    if (error || !created?.user) {
      console.error(`Auth create failed for ${acc.email}:`, error?.message);
      continue;
    }
    userId = created.user.id;
    console.log(`Created Auth (${acc.role}): ${acc.email}`);
  }

  // Upsert profile & jurisdictions if migration tables exist
  const { error: profErr } = await supabase.from("officer_profiles").upsert(
    {
      id: userId,
      full_name: acc.fullName,
      email: acc.email,
      designation: acc.designation,
      department: acc.department,
      role: acc.role,
      status: "Active",
    },
    { onConflict: "id" }
  );

  if (profErr) {
    console.warn(`Profile skip for ${acc.email} (run gov_portal_migration.sql first): ${profErr.message}`);
    continue;
  }

  await supabase.from("officer_jurisdictions").delete().eq("officer_id", userId);
  const jurRows = acc.jurisdictions.map((j) => ({
    officer_id: userId,
    area_type: j.area_type,
    area_name: j.area_name,
    station_id: j.station_id || null,
  }));
  if (jurRows.length > 0) {
    await supabase.from("officer_jurisdictions").insert(jurRows);
  }
}

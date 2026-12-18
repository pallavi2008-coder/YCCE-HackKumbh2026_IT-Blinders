-- ============================================================================
-- JALRAKSHAK — Master Foundation Database Migration (Additive & Non-Destructive)
-- SDG-04: Real-time Groundwater Resource Evaluation & Crisis Decision OS
-- Run in: Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Extend officer_profiles role constraint to include all 6 governance roles
alter table public.officer_profiles drop constraint if exists officer_profiles_role_check;
alter table public.officer_profiles add constraint officer_profiles_role_check
  check (role in (
    'super_admin',
    'admin',
    'policymaker',
    'researcher',
    'water_manager',
    'field_officer'
  ));

-- 2. Add data provenance & measurement convention metadata to stations & station_readings
alter table public.stations
  add column if not exists data_source_type text not null default 'HISTORICAL_DATASET'
    check (data_source_type in ('LIVE_EXTERNAL', 'HISTORICAL_DATASET', 'UPLOADED_DATASET', 'SIMULATED_DEMO', 'UNAVAILABLE')),
  add column if not exists measurement_convention text not null default 'unconfirmed_convention'
    check (measurement_convention in ('depth_bgl_m', 'piezometric_head_msl_m', 'signed_raw_telemetry_m', 'unconfirmed_convention')),
  add column if not exists measurement_unit text not null default 'm';

alter table public.station_readings
  add column if not exists data_source_type text not null default 'LIVE_EXTERNAL'
    check (data_source_type in ('LIVE_EXTERNAL', 'HISTORICAL_DATASET', 'UPLOADED_DATASET', 'SIMULATED_DEMO', 'UNAVAILABLE')),
  add column if not exists measurement_convention text not null default 'signed_raw_telemetry_m',
  add column if not exists measurement_unit text not null default 'm',
  add column if not exists raw_value_str text;

create unique index if not exists uq_station_readings_station_time
  on public.station_readings (station_id, measured_at);

-- 3. Historical Groundwater Observations Table (Preserves raw historical telemetry & convention)
create table if not exists public.historical_observations (
  id bigint generated always as identity primary key,
  station_id text not null references public.stations(id) on delete cascade,
  observed_at timestamptz not null,
  raw_value numeric(8, 3) not null,
  raw_value_str text,
  measurement_unit text not null default 'm',
  measurement_convention text not null default 'signed_raw_telemetry_m',
  data_source_type text not null default 'HISTORICAL_DATASET'
    check (data_source_type in ('LIVE_EXTERNAL', 'HISTORICAL_DATASET', 'UPLOADED_DATASET', 'SIMULATED_DEMO', 'UNAVAILABLE')),
  source_name text not null default 'Nagpur DWLR Historical Dataset',
  quality_status text not null default 'valid' check (quality_status in ('valid', 'suspect', 'invalid')),
  created_at timestamptz not null default now(),
  constraint uq_historical_obs_station_time_source unique (station_id, observed_at, source_name)
);

create index if not exists idx_historical_obs_station_time
  on public.historical_observations (station_id, observed_at desc);

-- 4. Meteorological Observations Table (Rainfall, temperature, humidity per station/tehsil)
create table if not exists public.meteorological_observations (
  id bigint generated always as identity primary key,
  station_id text references public.stations(id) on delete set null,
  tehsil text not null,
  observed_at timestamptz not null,
  rainfall_mm numeric(7, 2),
  temperature_c numeric(5, 2),
  humidity_pct numeric(5, 2),
  data_source_type text not null default 'UNAVAILABLE'
    check (data_source_type in ('LIVE_EXTERNAL', 'HISTORICAL_DATASET', 'UPLOADED_DATASET', 'SIMULATED_DEMO', 'UNAVAILABLE')),
  source_name text not null default 'IMD / Open-Meteo',
  created_at timestamptz not null default now(),
  constraint uq_meteo_tehsil_time_source unique (tehsil, observed_at, source_name)
);

create index if not exists idx_meteo_tehsil_time
  on public.meteorological_observations (tehsil, observed_at desc);

-- 5. Data Quality Flags Table
create table if not exists public.data_quality_flags (
  id bigint generated always as identity primary key,
  station_id text not null references public.stations(id) on delete cascade,
  reading_at timestamptz,
  flag_type text not null,
  severity text not null default 'warning' check (severity in ('info', 'warning', 'critical')),
  details text not null,
  data_source_type text not null default 'HISTORICAL_DATASET',
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_dq_flags_station_created
  on public.data_quality_flags (station_id, created_at desc);

-- 6. Analytics Results Table (Persisted station-level analytics snapshots)
create table if not exists public.analytics_results (
  id bigint generated always as identity primary key,
  station_id text not null references public.stations(id) on delete cascade,
  computed_at timestamptz not null default now(),
  latest_level_m numeric(8, 3),
  slope_per_day numeric(8, 5),
  annualized_rate_m_yr numeric(8, 3),
  volatility_stddev numeric(8, 3),
  risk_score numeric(5, 2),
  risk_level text not null,
  trend_direction text not null,
  valid_pct numeric(5, 2),
  data_source_type text not null default 'HISTORICAL_DATASET',
  measurement_convention text not null default 'signed_raw_telemetry_m',
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists idx_analytics_results_station_time
  on public.analytics_results (station_id, computed_at desc);

-- 7. Field Reports Table (Geo-tagged Field Officer submissions & supervisor verification)
create table if not exists public.field_reports (
  id text primary key,
  station_id text not null references public.stations(id) on delete cascade,
  station_name text not null,
  tehsil text,
  officer_id uuid not null references auth.users(id) on delete cascade,
  officer_name text not null,
  report_type text not null default 'Inspection'
    check (report_type in ('Inspection', 'Sensor Maintenance', 'Extraction Audit', 'Recharge Verification', 'Emergency Incident')),
  observed_condition text not null,
  observed_level_m numeric(7, 2),
  measurement_convention text not null default 'unconfirmed_convention',
  latitude double precision,
  longitude double precision,
  evidence_urls jsonb not null default '[]'::jsonb,
  status text not null default 'Submitted'
    check (status in ('Submitted', 'Under Review', 'Verified', 'Requires Follow-up')),
  reviewer_id uuid references auth.users(id),
  review_remarks text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_field_reports_station on public.field_reports (station_id, created_at desc);
create index if not exists idx_field_reports_officer on public.field_reports (officer_id, created_at desc);
create index if not exists idx_field_reports_status on public.field_reports (status);

-- 8. System Audit Logs Table
create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  actor_email text,
  actor_role text not null,
  action text not null,
  resource_type text not null,
  resource_id text,
  status_code integer not null default 200,
  ip_address text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created on public.audit_logs (created_at desc);
create index if not exists idx_audit_logs_actor on public.audit_logs (actor_id, created_at desc);
create index if not exists idx_audit_logs_resource on public.audit_logs (resource_type, resource_id);

-- 9. Policy Documents Table (Groundwater directives, advisories, and policy briefs)
create table if not exists public.policy_documents (
  id text primary key,
  title text not null,
  category text not null default 'Advisory'
    check (category in ('Advisory', 'Extraction Regulation', 'Recharge Mandate', 'Crisis Brief', 'Research Note')),
  summary text not null,
  content text,
  target_tehsils jsonb not null default '[]'::jsonb,
  status text not null default 'Draft'
    check (status in ('Draft', 'Active', 'Archived')),
  effective_date date,
  author_id uuid references auth.users(id) on delete set null,
  author_name text,
  document_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_policy_documents_status on public.policy_documents (status, created_at desc);

-- ============================================================================
-- Row-Level Security (RLS) & Grants for Governance Tables
-- ============================================================================
alter table public.historical_observations enable row level security;
alter table public.meteorological_observations enable row level security;
alter table public.data_quality_flags enable row level security;
alter table public.analytics_results enable row level security;
alter table public.field_reports enable row level security;
alter table public.audit_logs enable row level security;
alter table public.policy_documents enable row level security;

grant select on public.historical_observations,
  public.meteorological_observations,
  public.data_quality_flags,
  public.analytics_results,
  public.field_reports,
  public.audit_logs,
  public.policy_documents
  to authenticated;

-- Authenticated read access for scientific/monitoring datasets
drop policy if exists "Authenticated read historical_observations" on public.historical_observations;
create policy "Authenticated read historical_observations"
  on public.historical_observations for select to authenticated using (true);

drop policy if exists "Authenticated read meteorological_observations" on public.meteorological_observations;
create policy "Authenticated read meteorological_observations"
  on public.meteorological_observations for select to authenticated using (true);

drop policy if exists "Authenticated read data_quality_flags" on public.data_quality_flags;
create policy "Authenticated read data_quality_flags"
  on public.data_quality_flags for select to authenticated using (true);

drop policy if exists "Authenticated read analytics_results" on public.analytics_results;
create policy "Authenticated read analytics_results"
  on public.analytics_results for select to authenticated using (true);

-- Field Reports RLS: Super Admin / Water Manager / Admin / Policymaker read all; Field Officer reads own
drop policy if exists "Governance read field_reports" on public.field_reports;
create policy "Governance read field_reports"
  on public.field_reports for select to authenticated
  using (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('super_admin', 'admin', 'water_manager', 'policymaker')
    or officer_id = (select auth.uid())
  );

-- Audit Logs RLS: Super Admin, Admin, Policymaker only
drop policy if exists "Governance read audit_logs" on public.audit_logs;
create policy "Governance read audit_logs"
  on public.audit_logs for select to authenticated
  using (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('super_admin', 'admin', 'policymaker')
  );

-- Policy Documents RLS: All authenticated governance roles can read active policy documents
drop policy if exists "Authenticated read policy_documents" on public.policy_documents;
create policy "Authenticated read policy_documents"
  on public.policy_documents for select to authenticated using (true);

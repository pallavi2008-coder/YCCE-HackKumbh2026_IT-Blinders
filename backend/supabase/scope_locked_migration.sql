-- ============================================================================
-- JALRAKSHAK — Scope-Locked Implementation Migration (Additive & Non-Destructive)
-- Adds support for:
--   1. Discharge (L/s) & inline QC metadata on DWLR observations
--   2. Verified GEC-2015 extraction assessment inputs (never fabricated)
--   3. End-to-end Crisis Decision workflow linkage (alert_id, policy_citations, outcomes)
--   4. Geo-tagged Field Report linkage (alert_id, decision_id, location_source)
--   5. Policy Knowledge Base citation metadata (section_ref, page_ref, source_agency)
--   6. Forecast model version & training metadata tracking
-- Run in: Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Optional discharge & inline QC metadata on station_readings and historical_observations
alter table public.station_readings
  add column if not exists discharge_lps numeric(10, 3),
  add column if not exists qc_status text default 'VALID',
  add column if not exists qc_flags jsonb default '[]'::jsonb,
  add column if not exists qc_processed_at timestamptz;

alter table public.historical_observations
  add column if not exists discharge_lps numeric(10, 3);

-- 2. Verified GEC-2015 Extraction Assessments (strictly user/agency-provided verified inputs)
create table if not exists public.extraction_assessments (
  id bigint generated always as identity primary key,
  tehsil text not null,
  station_id text references public.stations(id) on delete set null,
  assessment_year text not null,
  annual_extractable_resource_ham numeric(12, 3) not null check (annual_extractable_resource_ham > 0),
  annual_groundwater_extraction_ham numeric(12, 3) not null check (annual_groundwater_extraction_ham >= 0),
  irrigation_extraction_ham numeric(12, 3),
  domestic_industrial_extraction_ham numeric(12, 3),
  extraction_stage_pct numeric(7, 2) generated always as (
    round((annual_groundwater_extraction_ham / annual_extractable_resource_ham) * 100.0, 2)
  ) stored,
  cgwb_category text not null default 'Safe'
    check (cgwb_category in ('Safe', 'Semi-Critical', 'Critical', 'Over-Exploited')),
  source_reference text not null,
  verified_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint uq_extraction_assessment_tehsil_year unique (tehsil, assessment_year)
);

create index if not exists idx_extraction_assessments_tehsil
  on public.extraction_assessments (tehsil, assessment_year desc);

-- 3. Crisis Decision Workflow linkage & outcome tracking on decisions
alter table public.decisions
  add column if not exists alert_id text references public.alerts(id) on delete set null,
  add column if not exists policy_citations jsonb not null default '[]'::jsonb,
  add column if not exists outcome_status text
    check (outcome_status is null or outcome_status in ('Pending', 'Completed', 'Unsuccessful')),
  add column if not exists before_level_m numeric(8, 3),
  add column if not exists after_level_m numeric(8, 3),
  add column if not exists outcome_notes text,
  add column if not exists outcome_recorded_at timestamptz;

create index if not exists idx_decisions_alert_id on public.decisions (alert_id);

-- 4. Geo-tagged Field Reports linkage to alerts & decisions + GPS/Manual source
alter table public.field_reports
  add column if not exists alert_id text references public.alerts(id) on delete set null,
  add column if not exists decision_id text references public.decisions(id) on delete set null,
  add column if not exists location_source text not null default 'manual'
    check (location_source in ('gps', 'manual'));

create index if not exists idx_field_reports_decision_id on public.field_reports (decision_id);
create index if not exists idx_field_reports_alert_id on public.field_reports (alert_id);

-- 5. Regional Policy Knowledge Base citation metadata
alter table public.policy_documents
  add column if not exists document_code text,
  add column if not exists source_agency text,
  add column if not exists section_ref text,
  add column if not exists page_ref text,
  add column if not exists applicable_risk_levels text[] not null default '{}';

-- 6. Forecasting model version & training metadata tracking
alter table public.station_forecasts
  add column if not exists model_type text,
  add column if not exists model_version text,
  add column if not exists training_metadata jsonb not null default '{}'::jsonb;

-- Enable RLS on extraction_assessments
alter table public.extraction_assessments enable row level security;
drop policy if exists "Authenticated read extraction_assessments" on public.extraction_assessments;
create policy "Authenticated read extraction_assessments"
  on public.extraction_assessments for select to authenticated using (true);

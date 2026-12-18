-- ============================================================================
-- JALRAKSHAK — Government Authority Roles, Officer Management & Action Workflow
-- Run this script in: Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Officer Profiles Table (linked to Supabase auth.users)
create table if not exists public.officer_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null unique,
  designation text not null,
  department text not null,
  role text not null check (role in ('super_admin', 'admin')),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Officer Jurisdictions Table (supports multiple areas & multiple officers per area)
create table if not exists public.officer_jurisdictions (
  id bigint generated always as identity primary key,
  officer_id uuid not null references public.officer_profiles(id) on delete cascade,
  area_type text not null check (area_type in ('tehsil', 'station', 'village')),
  area_name text not null,
  station_id text references public.stations(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_officer_jurisdictions_officer
  on public.officer_jurisdictions (officer_id);
create index if not exists idx_officer_jurisdictions_area
  on public.officer_jurisdictions (area_type, area_name);

-- 3. Extend existing public.decisions table for full government action workflow
alter table public.decisions
  add column if not exists assigned_officer text,
  add column if not exists assigned_officer_id uuid references auth.users(id),
  add column if not exists assigned_by uuid references auth.users(id),
  add column if not exists assigned_at timestamptz,
  add column if not exists acknowledged_at timestamptz,
  add column if not exists started_at timestamptz,
  add column if not exists progress_pct integer not null default 0,
  add column if not exists officer_remarks text,
  add column if not exists completion_report text,
  add column if not exists completion_submitted_at timestamptz,
  add column if not exists evidence_urls jsonb not null default '[]'::jsonb,
  add column if not exists due_at timestamptz,
  add column if not exists verified_by uuid references auth.users(id),
  add column if not exists verified_at timestamptz,
  add column if not exists verification_remarks text,
  add column if not exists updated_at timestamptz not null default now();

alter table public.decisions drop constraint if exists decisions_status_check;
alter table public.decisions add constraint decisions_status_check
  check (status in (
    'Pending Review',
    'Approved',
    'Assigned',
    'In Execution',
    'In Progress',
    'Completion Submitted',
    'Verified and Closed',
    'Returned for Revision',
    'Completed',
    'Dismissed'
  ));

alter table public.decisions drop constraint if exists decisions_progress_pct_check;
alter table public.decisions add constraint decisions_progress_pct_check
  check (progress_pct between 0 and 100);

create index if not exists idx_decisions_assigned_officer_id
  on public.decisions (assigned_officer_id);

-- 4. Action Audit Log Table
create table if not exists public.action_logs (
  id bigint generated always as identity primary key,
  decision_id text not null references public.decisions(id) on delete cascade,
  actor_id uuid references auth.users(id),
  actor_name text,
  actor_role text,
  action_type text not null,
  from_status text,
  to_status text,
  remarks text,
  evidence_urls jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_action_logs_decision_id
  on public.action_logs (decision_id, created_at desc);

-- 5. Enable Row-Level Security & Grants
alter table public.officer_profiles enable row level security;
alter table public.officer_jurisdictions enable row level security;
alter table public.action_logs enable row level security;

grant select on public.officer_profiles, public.officer_jurisdictions, public.action_logs to authenticated;

-- Officer Profiles RLS: Super Admin sees all; Officer sees only own profile
drop policy if exists "Super admin full access on officer_profiles" on public.officer_profiles;
create policy "Super admin full access on officer_profiles"
  on public.officer_profiles for all
  to authenticated
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin')
  with check (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin');

drop policy if exists "Officer read own profile" on public.officer_profiles;
create policy "Officer read own profile"
  on public.officer_profiles for select
  to authenticated
  using (id = (select auth.uid()));

-- Officer Jurisdictions RLS: Super Admin full access; Officer reads own
drop policy if exists "Super admin full access on officer_jurisdictions" on public.officer_jurisdictions;
create policy "Super admin full access on officer_jurisdictions"
  on public.officer_jurisdictions for all
  to authenticated
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin')
  with check (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin');

drop policy if exists "Officer read own jurisdictions" on public.officer_jurisdictions;
create policy "Officer read own jurisdictions"
  on public.officer_jurisdictions for select
  to authenticated
  using (officer_id = (select auth.uid()));

-- Decisions RLS: Super Admin full access; Admin Officer reads/updates only assigned actions
drop policy if exists "Allow public read on decisions" on public.decisions;
drop policy if exists "Allow admin or super_admin update on decisions" on public.decisions;
drop policy if exists "Allow super_admin insert on decisions" on public.decisions;
drop policy if exists "Super admin full access on decisions" on public.decisions;
create policy "Super admin full access on decisions"
  on public.decisions for all
  to authenticated
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin')
  with check (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin');

drop policy if exists "Admin read assigned decisions" on public.decisions;
create policy "Admin read assigned decisions"
  on public.decisions for select
  to authenticated
  using (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
    and assigned_officer_id = (select auth.uid())
  );

drop policy if exists "Admin update assigned decisions" on public.decisions;
create policy "Admin update assigned decisions"
  on public.decisions for update
  to authenticated
  using (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
    and assigned_officer_id = (select auth.uid())
  )
  with check (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
    and assigned_officer_id = (select auth.uid())
  );

-- Action Logs RLS
drop policy if exists "Super admin full access on action_logs" on public.action_logs;
create policy "Super admin full access on action_logs"
  on public.action_logs for all
  to authenticated
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin')
  with check (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin');

drop policy if exists "Admin read assigned action_logs" on public.action_logs;
create policy "Admin read assigned action_logs"
  on public.action_logs for select
  to authenticated
  using (
    exists (
      select 1 from public.decisions d
      where d.id = action_logs.decision_id
        and d.assigned_officer_id = (select auth.uid())
    )
  );

-- 6. Storage Bucket for Completion Evidence
insert into storage.buckets (id, name, public)
values ('action-evidence', 'action-evidence', false)
on conflict (id) do nothing;

drop policy if exists "Authenticated upload action evidence" on storage.objects;
create policy "Authenticated upload action evidence"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'action-evidence'
    and coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('admin', 'super_admin')
  );

drop policy if exists "Authenticated read action evidence" on storage.objects;
create policy "Authenticated read action evidence"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'action-evidence'
    and coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('admin', 'super_admin')
  );

-- ============================================================================
-- JALRAKSHAK — Action Management Role-Based Columns & RLS Migration
-- Run in Supabase Dashboard -> SQL Editor if you want assigned_officer saved
-- directly in Postgres and strict app_metadata role-based RLS enforced.
-- ============================================================================

alter table public.decisions
  add column if not exists assigned_officer text,
  add column if not exists updated_at timestamptz not null default now();

drop policy if exists "Allow authenticated update on decisions" on public.decisions;
create policy "Allow admin or super_admin update on decisions"
  on public.decisions for update
  to authenticated
  using (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('admin', 'super_admin')
  )
  with check (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('admin', 'super_admin')
  );

drop policy if exists "Allow super_admin insert on decisions" on public.decisions;
create policy "Allow super_admin insert on decisions"
  on public.decisions for insert
  to authenticated
  with check (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin'
  );

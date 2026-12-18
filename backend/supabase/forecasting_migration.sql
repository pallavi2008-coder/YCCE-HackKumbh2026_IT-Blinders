-- ============================================================================
-- JALRAKSHAK — Groundwater Forecasting Storage & Unique Reading Index
-- Run this script in: Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Prevent duplicate time-series readings per station & timestamp
create unique index if not exists uq_station_readings_station_time
  on public.station_readings (station_id, measured_at);

-- 2. Forecast Storage Table
create table if not exists public.station_forecasts (
  id bigint generated always as identity primary key,
  station_id text not null references public.stations(id) on delete cascade,
  generated_at timestamptz not null default now(),
  predicted_date date not null,
  horizon_days integer not null check (horizon_days in (7, 15, 30)),
  predicted_level_m numeric(7, 3) not null,
  lower_bound_m numeric(7, 3),
  upper_bound_m numeric(7, 3),
  forecast_model text not null,
  predicted_risk text not null check (
    predicted_risk in ('Safe', 'Moderate', 'High', 'Critical', 'Insufficient Data')
  ),
  confidence text,
  mae_m numeric(7, 3),
  rmse_m numeric(7, 3),
  is_stale boolean not null default false,
  explanation text,
  constraint uq_station_forecasts_station_horizon_date
    unique (station_id, horizon_days, predicted_date)
);

create index if not exists idx_station_forecasts_station_horizon
  on public.station_forecasts (station_id, horizon_days, predicted_date);

-- 3. Row-Level Security for station_forecasts
alter table public.station_forecasts enable row level security;

grant select on public.station_forecasts to authenticated;

drop policy if exists "Super admin full access on station_forecasts" on public.station_forecasts;
create policy "Super admin full access on station_forecasts"
  on public.station_forecasts for all
  to authenticated
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin')
  with check (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin');

drop policy if exists "Admin read permitted jurisdiction forecasts" on public.station_forecasts;
create policy "Admin read permitted jurisdiction forecasts"
  on public.station_forecasts for select
  to authenticated
  using (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
    and exists (
      select 1
      from public.stations s
      join public.officer_jurisdictions oj
        on oj.officer_id = (select auth.uid())
      where s.id = station_forecasts.station_id
        and (
          oj.station_id = s.id
          or lower(oj.area_name) = lower(s.tehsil)
          or lower(s.location) like '%' || lower(oj.area_name) || '%'
        )
    )
  );

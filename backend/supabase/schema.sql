-- ============================================================================
-- JALRAKSHAK — Groundwater Intelligence & Crisis Decision System
-- Supabase PostgreSQL Schema, Indexes, RLS Policies, and Seed Data
-- Run this script in: Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Stations Table (DWLR Monitoring Network)
create table if not exists public.stations (
  id text primary key,
  name text not null,
  location text not null,
  tehsil text not null,
  zone text not null,
  lat double precision not null,
  lng double precision not null,
  aquifer_type text not null,
  well_depth_m numeric(6, 2) not null,
  moderate_threshold_m numeric(6, 2) not null,
  critical_threshold_m numeric(6, 2) not null,
  current_level_m numeric(6, 2) not null,
  change_7d_m numeric(6, 2) not null default 0,
  change_30d_m numeric(6, 2) not null default 0,
  change_90d_m numeric(6, 2) not null default 0,
  risk text not null check (risk in ('safe', 'moderate', 'critical')),
  trend text not null,
  sensor_status text not null check (sensor_status in ('online', 'delayed', 'offline')),
  reliability_pct integer not null check (reliability_pct between 0 and 100),
  last_measurement timestamptz not null,
  fluctuation_index numeric(5, 2) not null default 0,
  active_alert_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Station Readings Table (Time-Series DWLR Telemetry)
create table if not exists public.station_readings (
  id bigint generated always as identity primary key,
  station_id text not null references public.stations(id) on delete cascade,
  measured_at timestamptz not null,
  level_m numeric(6, 2) not null,
  created_at timestamptz not null default now()
);

-- 3. Alerts Table (Groundwater Crisis Alerts)
create table if not exists public.alerts (
  id text primary key,
  station_id text not null references public.stations(id) on delete cascade,
  station_name text not null,
  location text not null,
  severity text not null check (severity in ('safe', 'moderate', 'critical')),
  status text not null check (status in ('Active', 'Acknowledged', 'Resolved')),
  detected_at timestamptz not null,
  resolved_at timestamptz,
  title text not null,
  description text not null,
  evidence text,
  recommended_response text,
  created_at timestamptz not null default now()
);

-- 4. Decisions Table (Decision Support Recommendations)
create table if not exists public.decisions (
  id text primary key,
  priority text not null,
  urgency_score integer not null check (urgency_score between 0 and 100),
  station_id text not null references public.stations(id) on delete cascade,
  affected_location text not null,
  detected_condition text not null,
  evidence text,
  recommended_action text not null,
  urgency text not null,
  expected_outcome text,
  data_reliability_pct integer check (data_reliability_pct between 0 and 100),
  status text not null check (status in ('Pending Review', 'Approved', 'In Progress', 'Completed', 'Dismissed')),
  rule_basis text,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- Indexes (Foreign Keys & Query Filters)
-- ============================================================================
create index if not exists idx_stations_risk on public.stations (risk);
create index if not exists idx_stations_tehsil on public.stations (tehsil);
create index if not exists idx_station_readings_station_time on public.station_readings (station_id, measured_at desc);
create index if not exists idx_alerts_station_id on public.alerts (station_id);
create index if not exists idx_alerts_status on public.alerts (status);
create index if not exists idx_decisions_station_id on public.decisions (station_id);
create index if not exists idx_decisions_status on public.decisions (status);

-- ============================================================================
-- Row-Level Security (RLS) & Data API Grants
-- ============================================================================
alter table public.stations enable row level security;
alter table public.station_readings enable row level security;
alter table public.alerts enable row level security;
alter table public.decisions enable row level security;

grant usage on schema public to anon, authenticated;
grant select on public.stations, public.station_readings, public.alerts, public.decisions to anon, authenticated;
grant insert, update on public.alerts, public.decisions to authenticated;

-- Public read policies for dashboard telemetry
drop policy if exists "Allow public read on stations" on public.stations;
create policy "Allow public read on stations"
  on public.stations for select
  to anon, authenticated
  using (true);

drop policy if exists "Allow public read on station_readings" on public.station_readings;
create policy "Allow public read on station_readings"
  on public.station_readings for select
  to anon, authenticated
  using (true);

drop policy if exists "Allow public read on alerts" on public.alerts;
create policy "Allow public read on alerts"
  on public.alerts for select
  to anon, authenticated
  using (true);

drop policy if exists "Allow public read on decisions" on public.decisions;
create policy "Allow public read on decisions"
  on public.decisions for select
  to anon, authenticated
  using (true);

-- Authenticated update policies for alert & decision workflows
drop policy if exists "Allow authenticated update on alerts" on public.alerts;
create policy "Allow authenticated update on alerts"
  on public.alerts for update
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Allow authenticated update on decisions" on public.decisions;
create policy "Allow authenticated update on decisions"
  on public.decisions for update
  to authenticated
  using (true)
  with check (true);

-- ============================================================================
-- Seed Data (Sample Nagpur District DWLR Stations, Alerts, Decisions)
-- ============================================================================
insert into public.stations (
  id, name, location, tehsil, zone, lat, lng, aquifer_type, well_depth_m,
  moderate_threshold_m, critical_threshold_m, current_level_m,
  change_7d_m, change_30d_m, change_90d_m, risk, trend, sensor_status,
  reliability_pct, last_measurement, fluctuation_index, active_alert_id
) values
  ('DWLR-NGP-01', 'Hingna MIDC Industrial Well', 'Hingna Industrial Belt, Sector C', 'Hingna', 'West Industrial Corridor', 21.0965, 78.9832, 'Deccan Trap Basalt (Fractured)', 48.0, 14.5, 18.0, 21.4, 0.65, 2.35, 4.90, 'critical', 'rapid_decline', 'online', 97, '2026-12-18T11:30:00+05:30', 0.84, 'ALT-NGP-101'),
  ('DWLR-NGP-02', 'Butibori Textile Zone Piezometer', 'Butibori MIDC Phase II', 'Nagpur Rural', 'South Industrial Cluster', 20.9288, 78.9994, 'Deccan Trap Basalt', 52.0, 15.0, 19.0, 20.8, 0.52, 1.95, 4.20, 'critical', 'rapid_decline', 'online', 95, '2026-12-18T11:35:00+05:30', 0.72, 'ALT-NGP-102'),
  ('DWLR-NGP-03', 'Kamptee Kanhan Basin Borewell', 'Kamptee Cantonment Perimeter', 'Kamptee', 'North-East Alluvial Belt', 21.2248, 79.1932, 'Kanhan Alluvial Deposit', 36.0, 12.0, 16.0, 17.6, 0.41, 1.65, 3.40, 'critical', 'declining', 'online', 93, '2026-12-18T11:20:00+05:30', 0.68, 'ALT-NGP-103'),
  ('DWLR-NGP-04', 'Kalmeshwar Agrarian Observation Well', 'Kalmeshwar Tehsil HQ', 'Kalmeshwar', 'North-West Recharge Zone', 21.2361, 78.9125, 'Weathered Vesicular Basalt', 42.0, 13.5, 17.5, 18.4, 0.36, 1.50, 3.15, 'critical', 'declining', 'delayed', 86, '2026-12-18T09:15:00+05:30', 0.91, 'ALT-NGP-104')
on conflict (id) do nothing;

insert into public.alerts (
  id, station_id, station_name, location, severity, status, detected_at,
  title, description, evidence, recommended_response
) values
  ('ALT-NGP-101', 'DWLR-NGP-01', 'Hingna MIDC Industrial Well', 'Hingna Industrial Belt, Sector C', 'critical', 'Active', '2026-12-18T08:15:00+05:30', 'Critical Aquifer Depletion & Rapid Drawdown', 'Water table reached 21.4 m bgl (+3.4 m past critical limit) with +2.35 m drop over 30 days.', '30-day decline rate 0.078 m/day; pumping variance index 0.84.', 'Dispatch GSDA inspection team; issue temporary borewell extraction cap for Sector C industrial units.'),
  ('ALT-NGP-102', 'DWLR-NGP-02', 'Butibori Textile Zone Piezometer', 'Butibori MIDC Phase II', 'critical', 'Active', '2026-12-18T06:40:00+05:30', 'Critical Threshold Breach in Industrial Cluster', 'Depth measured at 20.8 m bgl against 19.0 m critical boundary; steady industrial draw.', '90-day cumulative drawdown +4.20 m; zero recharge recovery in 6 weeks.', 'Enforce recycled process water mandate and audit unauthorized deep tube wells.'),
  ('ALT-NGP-103', 'DWLR-NGP-03', 'Kamptee Kanhan Basin Borewell', 'Kamptee Cantonment Perimeter', 'critical', 'Acknowledged', '2026-12-17T22:10:00+05:30', 'Alluvial Drinking-Belt Drawdown Warning', 'Kanhan alluvial water table dropped to 17.6 m bgl (+1.6 m past critical threshold).', '90-day cumulative drawdown +3.40 m; municipal abstraction surge.', 'Reallocate municipal abstraction to Kanhan surface water treatment reserve.')
on conflict (id) do nothing;

insert into public.decisions (
  id, priority, urgency_score, station_id, affected_location,
  detected_condition, evidence, recommended_action, urgency,
  expected_outcome, data_reliability_pct, status, rule_basis
) values
  ('DEC-01', 'P1 — Immediate', 96, 'DWLR-NGP-01', 'Hingna MIDC Sector C & Butibori Phase II', 'Concurrent critical aquifer breach (>20.8 m bgl) with >1.95 m 30-day drawdown.', 'DWLR-NGP-01 (+2.35 m/30d) and DWLR-NGP-02 (+1.95 m/30d) both exceed critical limits with high pumping variance.', 'Prioritize joint GSDA–MIDC field inspection; enforce staged industrial borewell pumping windows and mandate effluent-recycled cooling water.', 'Within 48 Hours', 'Stabilize drawdown velocity by 30–40% within 21 days and avert borewell dry-out.', 96, 'Pending Review', 'Rule R-CRIT-01: Critical breach > 1.5 m AND 30d slope > 0.06 m/day'),
  ('DEC-02', 'P1 — Immediate', 91, 'DWLR-NGP-03', 'Kamptee Kanhan Alluvial Belt', 'Critical depletion (17.6 m bgl) in high-permeability municipal water supply aquifer.', 'DWLR-NGP-03 exceeded 16.0 m limit; 90-day drop of 3.4 m threatens shallow drinking water wells.', 'Reallocate municipal abstraction to Kanhan surface water treatment reserve and suspend private commercial tanker extraction.', 'Within 72 Hours', 'Protect drinking water security for ~65,000 peri-urban residents.', 93, 'Approved', 'Rule R-DRINK-02: Alluvial drinking-belt breach > 1.0 m')
on conflict (id) do nothing;

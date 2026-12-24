-- ============================================================
-- CareLine HMS - multi-tenant schema
-- Run this file FIRST in the Supabase SQL Editor.
-- Then run supabase/02_functions.sql.
--
-- Every hospital is a tenant. Each table has hospital_id, and
-- the server limits every query to the signed-in user's hospital.
-- The super admin has no hospital and manages hospitals only.
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- hospitals
-- ------------------------------------------------------------
create table if not exists public.hospitals (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  code text not null unique,
  address text,
  phone text,
  email text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------
-- users: super admin has no hospital; all other roles belong to one hospital
-- ------------------------------------------------------------
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid references public.hospitals(id) on delete cascade,
  name text not null,
  email text not null,
  password_hash text not null,
  role text not null check (role in ('super_admin', 'admin', 'doctor', 'nurse', 'receptionist')),
  specialty text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint users_role_hospital_check check (
    (role = 'super_admin' and hospital_id is null)
    or (role <> 'super_admin' and hospital_id is not null)
  )
);
create unique index if not exists users_email_lower_key on public.users (lower(email));
create index if not exists users_hospital_idx on public.users (hospital_id);

-- ------------------------------------------------------------
-- sessions
-- ------------------------------------------------------------
create table if not exists public.sessions (
  token text primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on public.sessions (user_id);

-- ------------------------------------------------------------
-- patients
-- ------------------------------------------------------------
create table if not exists public.patients (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  mrn text,
  first_name text not null,
  last_name text not null,
  full_name text generated always as (first_name || ' ' || last_name) stored,
  dob date,
  gender text,
  phone text,
  email text,
  address text,
  blood_type text,
  allergies text,
  next_of_kin_name text,
  next_of_kin_phone text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint patients_hospital_mrn_key unique (hospital_id, mrn)
);
create index if not exists patients_hospital_idx on public.patients (hospital_id);

-- ------------------------------------------------------------
-- appointments (scheduled_at is local hospital time, no time zone)
-- ------------------------------------------------------------
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete restrict,
  doctor_id uuid not null references public.users(id) on delete restrict,
  scheduled_at timestamp without time zone not null,
  duration_min integer not null default 30 check (duration_min between 5 and 480),
  reason text,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'checked_in', 'completed', 'cancelled')),
  notes text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists appointments_hospital_idx on public.appointments (hospital_id, scheduled_at);
create index if not exists appointments_doctor_idx on public.appointments (doctor_id, scheduled_at);
create index if not exists appointments_patient_idx on public.appointments (patient_id);

-- ------------------------------------------------------------
-- visits (clinical records)
-- ------------------------------------------------------------
create table if not exists public.visits (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete restrict,
  doctor_id uuid not null references public.users(id) on delete restrict,
  appointment_id uuid references public.appointments(id) on delete set null,
  visit_date date not null,
  chief_complaint text,
  temperature numeric(5, 2),
  bp_systolic integer,
  bp_diastolic integer,
  pulse integer,
  resp_rate integer,
  weight numeric(6, 2),
  height numeric(6, 2),
  spo2 integer,
  diagnosis text,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists visits_hospital_idx on public.visits (hospital_id, visit_date);
create index if not exists visits_patient_idx on public.visits (patient_id);

-- ------------------------------------------------------------
-- prescriptions
-- ------------------------------------------------------------
create table if not exists public.prescriptions (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  visit_id uuid not null references public.visits(id) on delete cascade,
  medication text not null,
  dosage text,
  frequency text,
  duration text,
  instructions text,
  sort_order integer not null default 0
);
create index if not exists prescriptions_visit_idx on public.prescriptions (visit_id);

-- ------------------------------------------------------------
-- invoices
-- ------------------------------------------------------------
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  invoice_no text,
  patient_id uuid not null references public.patients(id) on delete restrict,
  status text not null default 'unpaid'
    check (status in ('unpaid', 'partial', 'paid', 'void')),
  issued_at timestamptz not null default now(),
  due_at date,
  notes text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint invoices_hospital_number_key unique (hospital_id, invoice_no)
);
create index if not exists invoices_hospital_idx on public.invoices (hospital_id);
create index if not exists invoices_patient_idx on public.invoices (patient_id);

-- ------------------------------------------------------------
-- invoice_items
-- ------------------------------------------------------------
create table if not exists public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  description text not null,
  quantity integer not null default 1 check (quantity > 0),
  unit_price_cents bigint not null default 0 check (unit_price_cents >= 0),
  sort_order integer not null default 0
);
create index if not exists invoice_items_invoice_idx on public.invoice_items (invoice_id);

-- ------------------------------------------------------------
-- payments
-- ------------------------------------------------------------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount_cents bigint not null check (amount_cents > 0),
  method text not null
    check (method in ('cash', 'card', 'mobile_money', 'bank_transfer', 'insurance')),
  reference text,
  paid_at timestamptz not null default now(),
  received_by uuid references public.users(id) on delete set null
);
create index if not exists payments_invoice_idx on public.payments (invoice_id);

-- ------------------------------------------------------------
-- inventory_items (medicines, supplies and equipment in stock)
-- ------------------------------------------------------------
create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  category text not null default 'medicine' check (category in ('medicine', 'supply', 'equipment')),
  unit text,
  quantity integer not null default 0 check (quantity >= 0),
  reorder_level integer not null default 0 check (reorder_level >= 0),
  unit_price_cents bigint not null default 0 check (unit_price_cents >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists inventory_items_hospital_idx on public.inventory_items (hospital_id);

-- ------------------------------------------------------------
-- inventory_issues (stock given out: who issued what, to whom and when)
-- ------------------------------------------------------------
create table if not exists public.inventory_issues (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  item_id uuid references public.inventory_items(id) on delete set null,
  item_name text not null,
  unit text,
  quantity integer not null check (quantity > 0),
  issued_to text not null,
  notes text,
  issued_by uuid references public.users(id) on delete set null,
  issued_by_name text,
  issued_at timestamptz not null default now()
);
create index if not exists inventory_issues_hospital_idx on public.inventory_issues (hospital_id, issued_at);

-- ------------------------------------------------------------
-- audit_logs (who did what, and when)
-- ------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid references public.hospitals(id) on delete cascade,
  user_id uuid references public.users(id) on delete set null,
  user_name text,
  user_role text,
  action text not null,
  entity_type text,
  entity_id text,
  summary text not null,
  details jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_hospital_idx on public.audit_logs (hospital_id, created_at desc);

-- ------------------------------------------------------------
-- Row Level Security
-- The Node server uses the service_role key, which bypasses RLS.
-- No policies are added, so the anon and authenticated keys can
-- not read or write any of these tables.
-- ------------------------------------------------------------
alter table public.hospitals enable row level security;
alter table public.users enable row level security;
alter table public.sessions enable row level security;
alter table public.patients enable row level security;
alter table public.appointments enable row level security;
alter table public.visits enable row level security;
alter table public.prescriptions enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
alter table public.payments enable row level security;
alter table public.inventory_items enable row level security;
alter table public.inventory_issues enable row level security;
alter table public.audit_logs enable row level security;

-- ------------------------------------------------------------
-- Table access for the server
-- The Node server uses the service_role key. Give that role access
-- to the tables explicitly, so the server works even if the
-- project's default privileges are not set.
-- ------------------------------------------------------------
grant usage on schema public to service_role;
grant select, insert, update, delete on table
  public.hospitals,
  public.users,
  public.sessions,
  public.patients,
  public.appointments,
  public.visits,
  public.prescriptions,
  public.invoices,
  public.invoice_items,
  public.payments,
  public.inventory_items,
  public.inventory_issues,
  public.audit_logs
to service_role;

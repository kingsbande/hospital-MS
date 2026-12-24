-- ============================================================
-- CareLine HMS - functions for per-hospital numbers
-- Run this file AFTER supabase/01_schema.sql.
--
-- Each hospital has its own patient number (P-00001...) and
-- invoice number (INV-00001...). These functions increase the
-- counter safely, even when two people save at the same time.
-- ============================================================

create table if not exists public.counters (
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  name text not null,
  value integer not null default 0,
  primary key (hospital_id, name)
);

alter table public.counters enable row level security;

-- The functions below run as the caller, so service_role needs access to this table.
grant select, insert, update, delete on table public.counters to service_role;

-- Next patient medical record number for one hospital, e.g. P-00007
create or replace function public.next_mrn(p_hospital_id uuid)
returns text
language sql
volatile
set search_path = public
as $$
  insert into public.counters (hospital_id, name, value)
  values (p_hospital_id, 'mrn', 1)
  on conflict (hospital_id, name) do update set value = counters.value + 1
  returning 'P-' || lpad(value::text, 5, '0');
$$;

-- Next invoice number for one hospital, e.g. INV-00004
create or replace function public.next_invoice_no(p_hospital_id uuid)
returns text
language sql
volatile
set search_path = public
as $$
  insert into public.counters (hospital_id, name, value)
  values (p_hospital_id, 'invoice', 1)
  on conflict (hospital_id, name) do update set value = counters.value + 1
  returning 'INV-' || lpad(value::text, 5, '0');
$$;

-- Only the server (service_role key) may call these functions.
revoke all on function public.next_mrn(uuid) from public;
revoke all on function public.next_invoice_no(uuid) from public;
grant execute on function public.next_mrn(uuid) to service_role;
grant execute on function public.next_invoice_no(uuid) to service_role;

begin;
create table public.staff (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  name text not null check (length(btrim(name)) > 0),
  role_label text,
  commission_rate numeric(5,4) check (commission_rate between 0 and 1),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id,id)
);
alter table public.locations add constraint locations_tenant_id_id_key unique (tenant_id,id);
create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  location_id uuid not null references public.locations(id),
  staff_id uuid not null references public.staff(id),
  status text not null default 'open' check (status in ('open','closed')),
  opening_float numeric(12,2) not null check (opening_float >= 0 and opening_float::text not in ('NaN','Infinity','-Infinity')),
  expected_cash numeric(12,2),
  counted_cash numeric(12,2) check (counted_cash >= 0 and counted_cash::text not in ('NaN','Infinity','-Infinity')),
  variance numeric(12,2),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  notes text,
  foreign key (tenant_id,location_id) references public.locations(tenant_id,id),
  foreign key (tenant_id,staff_id) references public.staff(tenant_id,id),
  check ((status='open' and closed_at is null and expected_cash is null and counted_cash is null and variance is null)
    or (status='closed' and closed_at is not null and expected_cash is not null and counted_cash is not null and variance is not null))
);
create unique index shifts_one_open_per_location on public.shifts(tenant_id,location_id) where status='open';
create index shifts_staff_idx on public.shifts(tenant_id,staff_id);
alter table public.staff enable row level security;
alter table public.shifts enable row level security;
create policy "tenant isolation" on public.staff for all to authenticated
 using (tenant_id=public.auth_tenant_id()) with check (tenant_id=public.auth_tenant_id());
create policy "TEMP_DEMO_public_read_write" on public.staff for all to anon
 using (tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593') with check (tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593');
create policy "tenant isolation" on public.shifts for select to authenticated using (tenant_id=public.auth_tenant_id());
create policy "TEMP_DEMO_public_read" on public.shifts for select to anon using (tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593');
-- Shift lifecycle is RPC-only; callers cannot forge reconciliation fields.
revoke all on public.staff,public.shifts from anon,authenticated;
grant select,insert on public.staff to anon,authenticated;
grant update(is_active) on public.staff to anon,authenticated;
grant select on public.shifts to anon,authenticated;

create function public.open_shift(p_tenant_id uuid,p_location_id uuid,p_staff_id uuid,p_opening_float numeric)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid;
begin
 if not coalesce((auth.role()='anon' and p_tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593')
   or (auth.role()='authenticated' and p_tenant_id=public.auth_tenant_id()),false) then raise exception 'Tenant access denied'; end if;
 if p_opening_float is null or p_opening_float < 0 or p_opening_float::text in ('NaN','Infinity','-Infinity') then raise exception 'Opening float must be a finite non-negative amount'; end if;
 perform 1 from public.locations where id=p_location_id and tenant_id=p_tenant_id;
 if not found then raise exception 'Location does not belong to this tenant'; end if;
 -- Serialize with roster deactivation while validating active status.
 perform 1 from public.staff where id=p_staff_id and tenant_id=p_tenant_id and is_active for update;
 if not found then raise exception 'Select an active staff member from this tenant'; end if;
 insert into public.shifts(tenant_id,location_id,staff_id,opening_float)
 values(p_tenant_id,p_location_id,p_staff_id,p_opening_float) returning id into v_id;
 return v_id;
end;
$$;
create function public.close_shift(p_shift_id uuid,p_counted_cash numeric,p_notes text default null)
returns public.shifts language plpgsql security definer set search_path=public,pg_temp as $$
declare v_shift public.shifts;
begin
 select * into v_shift from public.shifts where id=p_shift_id for update;
 if not found then raise exception 'Shift not found or access denied'; end if;
 if not coalesce((auth.role()='anon' and v_shift.tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593')
   or (auth.role()='authenticated' and v_shift.tenant_id=public.auth_tenant_id()),false) then raise exception 'Tenant access denied'; end if;
 if v_shift.status <> 'open' then raise exception 'Shift is not open'; end if;
 if p_counted_cash is null or p_counted_cash < 0 or p_counted_cash::text in ('NaN','Infinity','-Infinity') then raise exception 'Counted cash must be a finite non-negative amount'; end if;
 -- Prompt 1 only: no sale/refund cash is included yet.
 update public.shifts set expected_cash=opening_float,counted_cash=round(p_counted_cash,2),
 variance=round(p_counted_cash,2)-opening_float,status='closed',closed_at=now(),notes=nullif(btrim(p_notes),'')
 where id=p_shift_id returning * into v_shift;
 return v_shift;
end;
$$;
revoke all on function public.open_shift(uuid,uuid,uuid,numeric),public.close_shift(uuid,numeric,text) from public;
grant execute on function public.open_shift(uuid,uuid,uuid,numeric),public.close_shift(uuid,numeric,text) to anon,authenticated;
commit;

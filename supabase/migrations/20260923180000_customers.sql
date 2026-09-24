begin;
-- Customer foundation; demo access explicitly authorized for this tier.
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  name text not null check (length(btrim(name)) > 0),
  phone text,
  email text,
  notes text,
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);
alter table public.customers enable row level security;
create policy "tenant isolation" on public.customers
  for all to authenticated using (tenant_id = public.auth_tenant_id())
  with check (tenant_id = public.auth_tenant_id());
create policy "TEMP_DEMO_public_read_write" on public.customers
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');
grant select, insert, update, delete on public.customers to anon, authenticated;
alter table public.orders add column customer_id uuid references public.customers(id);
-- Enforce ownership even for direct writes and SECURITY DEFINER callers.
alter table public.orders add constraint orders_customer_tenant_fkey
  foreign key (tenant_id, customer_id) references public.customers(tenant_id, id);
create index orders_customer_history_idx on public.orders(tenant_id, customer_id, created_at desc);
create index customers_tenant_name_idx on public.customers(tenant_id, name);

-- Remove old signatures to avoid ambiguous PostgREST overload resolution.
-- Default null preserves callers that omit the new argument.
drop function public.create_sale_order(uuid, uuid, jsonb, numeric, text, jsonb);
drop function public.hold_order(uuid, uuid, jsonb, numeric, text);

create or replace function create_sale_order(
  p_tenant_id uuid,
  p_location_id uuid,
  p_cart jsonb,                        -- [{item_id, qty, unit_price, discount_amount, variant_id?}]
  p_order_discount numeric default 0,
  p_discount_reason text default null,
  p_payments jsonb default '[]'::jsonb, -- [{method, amount}]
  p_customer_id uuid default null
) returns uuid as $$
declare
  v_order_id uuid;
  v_elem jsonb;
  v_item_id uuid;
  v_variant_id uuid;
  v_qty numeric;
  v_unit_price numeric;
  v_line_discount numeric;
  v_totals jsonb;
  v_subtotal numeric;
  v_tax numeric;
  v_total numeric;
  v_payments_total numeric;
  v_item_price numeric;
  v_price_delta numeric;
begin
  if not coalesce(((auth.role() = 'anon' and p_tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
    or (auth.role() = 'authenticated' and p_tenant_id = public.auth_tenant_id())), false) then
    raise exception 'Tenant access denied';
  end if;
  if p_customer_id is not null and not exists (
    select 1 from public.customers where id = p_customer_id and tenant_id = p_tenant_id
  ) then
    raise exception 'Customer does not belong to this tenant';
  end if;
  v_totals := compute_order_totals(p_tenant_id, p_cart, p_order_discount);
  v_subtotal := (v_totals->>'subtotal')::numeric;
  v_tax := (v_totals->>'tax')::numeric;
  v_total := (v_totals->>'total')::numeric;

  select coalesce(sum((p->>'amount')::numeric), 0) into v_payments_total
  from jsonb_array_elements(p_payments) as p;

  if abs(v_payments_total - v_total) > 0.01 then
    raise exception 'Payments total (%) does not match order total (%)',
      v_payments_total, v_total;
  end if;

  insert into orders (
    tenant_id, location_id, order_type, status,
    subtotal, tax, discount, total, discount_reason, customer_id
  ) values (
    p_tenant_id, p_location_id, 'sale', 'completed',
    v_subtotal, v_tax, p_order_discount, v_total, p_discount_reason, p_customer_id
  ) returning id into v_order_id;

  for v_elem in select * from jsonb_array_elements(p_cart) loop
    v_item_id := (v_elem->>'item_id')::uuid;
    v_variant_id := nullif(v_elem->>'variant_id', '')::uuid;
    v_qty := (v_elem->>'qty')::numeric;
    v_line_discount := coalesce((v_elem->>'discount_amount')::numeric, 0);

    select price into v_item_price from items where id = v_item_id and tenant_id = p_tenant_id;

    if v_variant_id is not null then
      select price_delta into v_price_delta
      from item_variants
      where id = v_variant_id and item_id = v_item_id and tenant_id = p_tenant_id and is_active = true;
      if v_price_delta is null then
        raise exception 'Variant % does not belong to item %', v_variant_id, v_item_id;
      end if;
      v_unit_price := v_item_price + v_price_delta;
    else
      v_unit_price := coalesce((v_elem->>'unit_price')::numeric, v_item_price);
    end if;

    insert into order_items (order_id, item_id, variant_id, qty, unit_price, discount_amount)
    values (v_order_id, v_item_id, v_variant_id, v_qty, v_unit_price, v_line_discount);

    insert into stock_ledger (tenant_id, location_id, item_id, variant_id, delta_qty, reason_type, reference_id)
    values (p_tenant_id, p_location_id, v_item_id, v_variant_id, -v_qty, 'sale', v_order_id);
  end loop;

  insert into payments (tenant_id, order_id, method, amount)
  select p_tenant_id, v_order_id, p->>'method', (p->>'amount')::numeric
  from jsonb_array_elements(p_payments) as p;

  return v_order_id;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create or replace function hold_order(
  p_tenant_id uuid,
  p_location_id uuid,
  p_cart jsonb,                        -- [{item_id, qty, unit_price, discount_amount, variant_id?}]
  p_order_discount numeric default 0,
  p_discount_reason text default null,
  p_customer_id uuid default null
) returns uuid as $$
declare
  v_order_id uuid;
  v_totals jsonb;
  v_subtotal numeric;
  v_tax numeric;
  v_total numeric;
  v_elem jsonb;
  v_item_id uuid;
  v_variant_id uuid;
  v_unit_price numeric;
  v_item_price numeric;
  v_price_delta numeric;
begin
  if not coalesce(((auth.role() = 'anon' and p_tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
    or (auth.role() = 'authenticated' and p_tenant_id = public.auth_tenant_id())), false) then
    raise exception 'Tenant access denied';
  end if;
  if p_customer_id is not null and not exists (
    select 1 from public.customers where id = p_customer_id and tenant_id = p_tenant_id
  ) then
    raise exception 'Customer does not belong to this tenant';
  end if;
  v_totals := compute_order_totals(p_tenant_id, p_cart, p_order_discount);
  v_subtotal := (v_totals->>'subtotal')::numeric;
  v_tax := (v_totals->>'tax')::numeric;
  v_total := (v_totals->>'total')::numeric;

  insert into orders (
    tenant_id, location_id, order_type, status,
    subtotal, tax, discount, total, discount_reason, customer_id
  ) values (
    p_tenant_id, p_location_id, 'sale', 'held',
    v_subtotal, v_tax, p_order_discount, v_total, p_discount_reason, p_customer_id
  ) returning id into v_order_id;

  for v_elem in select * from jsonb_array_elements(p_cart) loop
    v_item_id := (v_elem->>'item_id')::uuid;
    v_variant_id := nullif(v_elem->>'variant_id', '')::uuid;

    select price into v_item_price from items where id = v_item_id and tenant_id = p_tenant_id;

    if v_variant_id is not null then
      select price_delta into v_price_delta
      from item_variants
      where id = v_variant_id and item_id = v_item_id and tenant_id = p_tenant_id and is_active = true;
      if v_price_delta is null then
        raise exception 'Variant % does not belong to item %', v_variant_id, v_item_id;
      end if;
      v_unit_price := v_item_price + v_price_delta;
    else
      v_unit_price := coalesce((v_elem->>'unit_price')::numeric, v_item_price);
    end if;

    insert into order_items (order_id, item_id, variant_id, qty, unit_price, discount_amount)
    values (
      v_order_id,
      v_item_id,
      v_variant_id,
      (v_elem->>'qty')::numeric,
      v_unit_price,
      coalesce((v_elem->>'discount_amount')::numeric, 0)
    );
  end loop;

  return v_order_id;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

revoke all on function public.create_sale_order(uuid, uuid, jsonb, numeric, text, jsonb, uuid) from public;
revoke all on function public.hold_order(uuid, uuid, jsonb, numeric, text, uuid) from public;
grant execute on function public.create_sale_order(uuid, uuid, jsonb, numeric, text, jsonb, uuid) to anon, authenticated;
grant execute on function public.hold_order(uuid, uuid, jsonb, numeric, text, uuid) to anon, authenticated;

commit;

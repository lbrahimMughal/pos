begin;
create table public.pricing_tiers (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id),
 name text not null check (length(btrim(name)) > 0),
 created_at timestamptz not null default now(),
 unique(tenant_id,id)
);
alter table public.pricing_tiers enable row level security;
create policy "tenant isolation" on public.pricing_tiers for all to authenticated
 using(tenant_id=public.auth_tenant_id()) with check(tenant_id=public.auth_tenant_id());
create policy "TEMP_DEMO_public_read_write" on public.pricing_tiers for all to anon
 using(tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593') with check(tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593');
alter table public.customers add column pricing_tier_id uuid references public.pricing_tiers(id);
alter table public.customers add constraint customers_pricing_tier_tenant_fkey
 foreign key(tenant_id,pricing_tier_id) references public.pricing_tiers(tenant_id,id);
create index customers_pricing_tier_idx on public.customers(tenant_id,pricing_tier_id);
-- Overrides are tenant-scoped, including both parent foreign keys.
alter table public.items add constraint items_tenant_id_id_key unique(tenant_id,id);
create table public.pricing_tier_overrides (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id),
 pricing_tier_id uuid not null references public.pricing_tiers(id),
 item_id uuid not null references public.items(id),
 override_type text not null check(override_type in ('percent_off','fixed_price')),
 override_value numeric(12,2) not null,
 unique(pricing_tier_id,item_id),
 foreign key(tenant_id,pricing_tier_id) references public.pricing_tiers(tenant_id,id),
 foreign key(tenant_id,item_id) references public.items(tenant_id,id),
 check(override_value >= 0 and override_value::text not in ('NaN','Infinity','-Infinity')),
 check(override_type <> 'percent_off' or override_value <= 100)
);
alter table public.pricing_tier_overrides enable row level security;
create policy "tenant isolation" on public.pricing_tier_overrides for all to authenticated
 using(tenant_id=public.auth_tenant_id()) with check(tenant_id=public.auth_tenant_id());
create policy "TEMP_DEMO_public_read_write" on public.pricing_tier_overrides for all to anon
 using(tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593') with check(tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593');
grant select,insert,update,delete on public.pricing_tiers,public.pricing_tier_overrides to anon,authenticated;
-- Add only the new writable column; loyalty cache stays protected.
grant insert(pricing_tier_id),update(pricing_tier_id) on public.customers to anon,authenticated;

-- Pricing order: catalog + variant, tier, manual line discount, tax, order/loyalty discount.
create or replace function compute_order_totals(
  p_tenant_id uuid,
  p_cart jsonb,                        -- [{item_id, qty, unit_price, discount_amount, variant_id?}]
  p_order_discount numeric default 0,
  p_points_redeemed integer default 0,
  p_customer_id uuid default null
) returns jsonb as $$
declare
  v_tier_id uuid;
  v_tier_name text;
  v_override_type text;
  v_override_value numeric;
  v_list_price numeric;
  v_loyalty jsonb;
  v_elem jsonb;
  v_item_id uuid;
  v_variant_id uuid;
  v_category_id uuid;
  v_rate numeric;
  v_qty numeric;
  v_unit_price numeric;
  v_line_discount numeric;
  v_line_subtotal numeric;
  v_subtotal numeric := 0;
  v_tax numeric := 0;
  v_total numeric;
  v_lines jsonb := '[]'::jsonb;
  v_item_price numeric;
  v_price_delta numeric;
begin
  if not coalesce((auth.role()='anon' and p_tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593')
    or (auth.role()='authenticated' and p_tenant_id=public.auth_tenant_id()),false) then raise exception 'Tenant access denied'; end if;
  if p_customer_id is not null then
    select pricing_tier_id into v_tier_id from public.customers where id=p_customer_id and tenant_id=p_tenant_id;
    if not found then raise exception 'Customer does not belong to this tenant'; end if;
    select name into v_tier_name from public.pricing_tiers where id=v_tier_id and tenant_id=p_tenant_id;
  end if;
  for v_elem in select * from jsonb_array_elements(p_cart) loop
    v_item_id := (v_elem->>'item_id')::uuid;
    v_variant_id := nullif(v_elem->>'variant_id', '')::uuid;
    v_qty := (v_elem->>'qty')::numeric;
    v_line_discount := coalesce((v_elem->>'discount_amount')::numeric, 0);

    select category_id, price into v_category_id, v_item_price
    from items
    where id = v_item_id and tenant_id = p_tenant_id;

    if not found then raise exception 'Item does not belong to this tenant'; end if;

    if v_variant_id is not null then
      select price_delta into v_price_delta
      from item_variants
      where id = v_variant_id and item_id = v_item_id and tenant_id = p_tenant_id and is_active = true;

      if v_price_delta is null then
        raise exception 'Variant % does not belong to item %', v_variant_id, v_item_id;
      end if;

      v_unit_price := v_item_price + v_price_delta;
    else
      v_unit_price := v_item_price;
    end if;

    v_list_price := v_unit_price;
    select override_type,override_value into v_override_type,v_override_value
      from public.pricing_tier_overrides
      where tenant_id=p_tenant_id and pricing_tier_id=v_tier_id and item_id=v_item_id;
    if v_override_type='percent_off' then
      v_unit_price := round(v_list_price * (1 - v_override_value / 100),2);
    elsif v_override_type='fixed_price' then
      v_unit_price := v_override_value;
    end if;
    if v_qty is null or v_qty <= 0 or v_qty::text in ('NaN','Infinity','-Infinity')
      or v_unit_price < 0 or v_unit_price::text in ('NaN','Infinity','-Infinity')
      or v_line_discount < 0 or v_line_discount > v_qty*v_unit_price
      or v_line_discount::text in ('NaN','Infinity','-Infinity') then
      raise exception 'Invalid quantity, price, or line discount for item %',v_item_id;
    end if;

    select coalesce(
      (select rate from tax_rates
        where tenant_id = p_tenant_id and category_id = v_category_id limit 1),
      (select rate from tax_rates
        where tenant_id = p_tenant_id and category_id is null limit 1),
      0
    ) into v_rate;

    v_line_subtotal := (v_qty * v_unit_price) - v_line_discount;
    v_subtotal := v_subtotal + v_line_subtotal;
    v_tax := v_tax + v_line_subtotal * v_rate;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_item_id,
      'variant_id', v_variant_id,
      'unit_price', v_unit_price,
      'list_unit_price', v_list_price,
      'qty', v_qty,
      'discount_amount', v_line_discount,
      'pricing_tier_id', case when v_override_type is not null then v_tier_id end,
      'tier_name', case when v_override_type is not null then v_tier_name end,
      'override_type', v_override_type,
      'override_value', v_override_value,
      'line_subtotal', v_line_subtotal,
      'tax_rate', v_rate,
      'line_tax', v_line_subtotal * v_rate
    );
  end loop;

  v_total := v_subtotal - p_order_discount + v_tax;
  if v_total < 0 then
    raise exception 'Order total cannot be negative: subtotal % minus order discount % plus tax % = %',
      v_subtotal, p_order_discount, v_tax, v_total;
  end if;

  v_loyalty := public.compute_loyalty_totals(p_tenant_id,p_customer_id,p_points_redeemed,v_total);
  return v_loyalty || jsonb_build_object(
    'subtotal', v_subtotal,
    'tax', v_tax,
    'total', (v_loyalty->>'total')::numeric,
    'order_discount', p_order_discount + (v_loyalty->>'loyalty_discount')::numeric,
    'lines', v_lines
  );
end;
$$ language plpgsql security definer set search_path=public,pg_temp;

create or replace function create_sale_order(
  p_tenant_id uuid,
  p_location_id uuid,
  p_cart jsonb,                        -- [{item_id, qty, unit_price, discount_amount, variant_id?}]
  p_order_discount numeric default 0,
  p_discount_reason text default null,
  p_payments jsonb default '[]'::jsonb, -- [{method, amount}]
  p_customer_id uuid default null,
  p_points_redeemed integer default 0
) returns uuid as $$
declare
  v_order_id uuid;
  v_elem jsonb;
  v_totals jsonb;
  v_subtotal numeric;
  v_tax numeric;
  v_total numeric;
  v_payments_total numeric;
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
  -- Lock before reading points so simultaneous redemptions cannot overspend.
  if p_customer_id is not null then
    perform 1 from public.customers where id=p_customer_id and tenant_id=p_tenant_id for update;
  end if;
  v_totals := compute_order_totals(p_tenant_id, p_cart, p_order_discount,p_points_redeemed,p_customer_id);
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
    v_subtotal, v_tax, (v_totals->>'order_discount')::numeric, v_total, p_discount_reason, p_customer_id
  ) returning id into v_order_id;

  -- Persist the exact priced lines from the shared totals function.
  for v_elem in select * from jsonb_array_elements(v_totals->'lines') loop
    insert into public.order_items(order_id,item_id,variant_id,qty,unit_price,discount_amount,modifiers)
    values(v_order_id,(v_elem->>'item_id')::uuid,(v_elem->>'variant_id')::uuid,
      (v_elem->>'qty')::numeric,(v_elem->>'unit_price')::numeric,(v_elem->>'discount_amount')::numeric,
      jsonb_build_object('pricing',v_elem));
    insert into public.stock_ledger(tenant_id,location_id,item_id,variant_id,delta_qty,reason_type,reference_id)
    values(p_tenant_id,p_location_id,(v_elem->>'item_id')::uuid,(v_elem->>'variant_id')::uuid,
      -(v_elem->>'qty')::numeric,'sale',v_order_id);
  end loop;

  insert into payments (tenant_id, order_id, method, amount)
  select p_tenant_id, v_order_id, p->>'method', (p->>'amount')::numeric
  from jsonb_array_elements(p_payments) as p;

  if p_customer_id is not null then
    if p_points_redeemed > 0 then
      insert into public.loyalty_ledger(tenant_id,customer_id,delta_points,reason_type,reference_id)
      values(p_tenant_id,p_customer_id,-p_points_redeemed,'redeemed',v_order_id);
    end if;
    insert into public.loyalty_ledger(tenant_id,customer_id,delta_points,reason_type,reference_id)
    values(p_tenant_id,p_customer_id,(v_totals->>'points_earned')::integer,'earned',v_order_id);
  end if;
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
  v_totals := compute_order_totals(p_tenant_id, p_cart, p_order_discount,0,p_customer_id);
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

  -- Persist the exact priced lines from the shared totals function.
  for v_elem in select * from jsonb_array_elements(v_totals->'lines') loop
    insert into public.order_items(order_id,item_id,variant_id,qty,unit_price,discount_amount,modifiers)
    values(v_order_id,(v_elem->>'item_id')::uuid,(v_elem->>'variant_id')::uuid,
      (v_elem->>'qty')::numeric,(v_elem->>'unit_price')::numeric,(v_elem->>'discount_amount')::numeric,
      jsonb_build_object('pricing',v_elem));
  end loop;

  return v_order_id;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

commit;

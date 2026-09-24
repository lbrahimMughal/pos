begin;
alter table public.customers add column loyalty_points integer not null default 0 check (loyalty_points >= 0);
create table public.loyalty_ledger (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id),
 customer_id uuid not null references public.customers(id),
 delta_points integer not null,
 reason_type text not null check (reason_type in ('earned','redeemed','adjustment')),
 reference_id uuid,
 created_at timestamptz not null default now(),
 foreign key (tenant_id, customer_id) references public.customers(tenant_id,id),
 check ((reason_type = 'earned' and delta_points >= 0) or (reason_type = 'redeemed' and delta_points < 0) or reason_type = 'adjustment')
);
create index loyalty_customer_history_idx on public.loyalty_ledger(tenant_id,customer_id,created_at desc);
create unique index loyalty_order_reason_idx on public.loyalty_ledger(reference_id,reason_type)
 where reference_id is not null and reason_type in ('earned','redeemed');
alter table public.loyalty_ledger enable row level security;
create policy "tenant isolation" on public.loyalty_ledger for select to authenticated
 using (tenant_id = public.auth_tenant_id());
create policy "TEMP_DEMO_public_read" on public.loyalty_ledger for select to anon
 using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');
-- Client ledger access is read-only; all writes come from transactional RPCs.
revoke all on public.loyalty_ledger from anon, authenticated;
grant select on public.loyalty_ledger to anon, authenticated;
-- Prevent the derived cache being forged through customer CRUD.
revoke insert, update on public.customers from anon, authenticated;
grant insert(id,tenant_id,name,phone,email,notes,created_at) on public.customers to anon, authenticated;
grant update(name,phone,email,notes) on public.customers to anon, authenticated;

update public.tenants set settings = jsonb_build_object('loyalty_earn_rate',0.01,'loyalty_redeem_value',1) || settings
 where id='5c14b48a-1db6-4953-8f1a-d8e1835ef593';

-- Serialize ledger writes and rebuild cache from the source of truth.
create function public.apply_loyalty_ledger() returns trigger language plpgsql security definer
set search_path=public,pg_temp as $$
declare v_balance bigint;
begin
 perform 1 from public.customers where id=new.customer_id and tenant_id=new.tenant_id for update;
 if not found then raise exception 'Customer does not belong to this tenant'; end if;
 select coalesce(sum(delta_points),0) + new.delta_points into v_balance
 from public.loyalty_ledger where customer_id=new.customer_id and tenant_id=new.tenant_id;
 if v_balance < 0 or v_balance > 2147483647 then raise exception 'Invalid loyalty balance'; end if;
 update public.customers set loyalty_points=v_balance::integer where id=new.customer_id and tenant_id=new.tenant_id;
 return new;
end $$;
revoke all on function public.apply_loyalty_ledger() from public;
create trigger loyalty_ledger_cache before insert on public.loyalty_ledger
 for each row execute function public.apply_loyalty_ledger();

-- Shared loyalty math used by totals and completion of stored held orders.
-- p_base_total already includes ordinary discounts and tax.
create function public.compute_loyalty_totals(p_tenant_id uuid,p_customer_id uuid,p_points_redeemed integer,p_base_total numeric)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_settings jsonb; v_rate numeric; v_value numeric; v_discount numeric; v_total numeric; v_balance bigint; v_earned integer;
begin
 if not coalesce((auth.role()='anon' and p_tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593')
   or (auth.role()='authenticated' and p_tenant_id=public.auth_tenant_id()),false) then raise exception 'Tenant access denied'; end if;
 if p_points_redeemed is null or p_points_redeemed < 0 then raise exception 'Redeemed points must be a nonnegative integer'; end if;
 if p_points_redeemed > 0 and p_customer_id is null then raise exception 'Customer required to redeem points'; end if;
 if p_customer_id is not null then
  perform 1 from public.customers where id=p_customer_id and tenant_id=p_tenant_id;
  if not found then raise exception 'Customer does not belong to this tenant'; end if;
  select coalesce(sum(delta_points),0) into v_balance from public.loyalty_ledger where customer_id=p_customer_id and tenant_id=p_tenant_id;
  if p_points_redeemed > v_balance then raise exception 'Insufficient loyalty points'; end if;
 end if;
 select settings into v_settings from public.tenants where id=p_tenant_id;
 v_rate:=coalesce((v_settings->>'loyalty_earn_rate')::numeric,0.01);
 v_value:=coalesce((v_settings->>'loyalty_redeem_value')::numeric,1);
 if v_rate < 0 or v_value <= 0 or v_rate::text in ('NaN','Infinity','-Infinity') or v_value::text in ('NaN','Infinity','-Infinity') then
  raise exception 'Invalid loyalty configuration';
 end if;
 v_discount:=round(p_points_redeemed*v_value,2);
 v_total:=round(p_base_total-v_discount,2);
 if p_base_total-v_discount < 0 then raise exception 'Points discount exceeds order total'; end if;
 v_earned:=case when p_customer_id is null then 0 else floor(v_total*v_rate)::integer end;
 return jsonb_build_object('total',v_total,'loyalty_discount',v_discount,'points_redeemed',p_points_redeemed,'points_earned',v_earned);
end $$;
revoke all on function public.compute_loyalty_totals(uuid,uuid,integer,numeric) from public;

-- Replace signatures, avoiding ambiguous PostgREST overloads; defaults preserve old callers.
drop function public.quote_sale_order(uuid,jsonb,numeric);
drop function public.compute_order_totals(uuid,jsonb,numeric);
drop function public.create_sale_order(uuid,uuid,jsonb,numeric,text,jsonb,uuid);

create or replace function compute_order_totals(
  p_tenant_id uuid,
  p_cart jsonb,                        -- [{item_id, qty, unit_price, discount_amount, variant_id?}]
  p_order_discount numeric default 0,
  p_points_redeemed integer default 0,
  p_customer_id uuid default null
) returns jsonb as $$
declare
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
  for v_elem in select * from jsonb_array_elements(p_cart) loop
    v_item_id := (v_elem->>'item_id')::uuid;
    v_variant_id := nullif(v_elem->>'variant_id', '')::uuid;
    v_qty := (v_elem->>'qty')::numeric;
    v_line_discount := coalesce((v_elem->>'discount_amount')::numeric, 0);

    select category_id, price into v_category_id, v_item_price
    from items
    where id = v_item_id and tenant_id = p_tenant_id;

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

create function public.quote_sale_order(p_tenant_id uuid,p_cart jsonb,p_order_discount numeric default 0,p_points_redeemed integer default 0,p_customer_id uuid default null)
returns jsonb language sql security definer set search_path=public,pg_temp as $$
 select public.compute_order_totals(p_tenant_id,p_cart,p_order_discount,p_points_redeemed,p_customer_id);
$$;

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

create or replace function resume_and_complete_held_order(
  p_order_id uuid,
  p_payments jsonb                       -- [{method, amount}]
) returns uuid as $$
declare
  v_order record;
  v_loyalty jsonb;
  v_payments_total numeric;
begin
  select * into v_order
  from orders
  where id = p_order_id and status = 'held' for update;

  if v_order is null then
    raise exception 'Held order % not found', p_order_id;
  end if;

  if v_order.customer_id is not null then
    perform 1 from public.customers where id=v_order.customer_id and tenant_id=v_order.tenant_id for update;
  end if;
  v_loyalty:=public.compute_loyalty_totals(v_order.tenant_id,v_order.customer_id,0,v_order.total);
  select coalesce(sum((p->>'amount')::numeric), 0) into v_payments_total
  from jsonb_array_elements(p_payments) as p;

  if abs(v_payments_total - v_order.total) > 0.01 then
    raise exception 'Payments total (%) does not match order total (%)',
      v_payments_total, v_order.total;
  end if;

  update orders set status = 'completed' where id = p_order_id;

  insert into stock_ledger (tenant_id, location_id, item_id, variant_id, delta_qty, reason_type, reference_id)
  select v_order.tenant_id, v_order.location_id, oi.item_id, oi.variant_id, -oi.qty, 'sale', p_order_id
  from order_items oi
  where oi.order_id = p_order_id;

  insert into payments (tenant_id, order_id, method, amount)
  select v_order.tenant_id, p_order_id, p->>'method', (p->>'amount')::numeric
  from jsonb_array_elements(p_payments) as p;

  if v_order.customer_id is not null then
    insert into public.loyalty_ledger(tenant_id,customer_id,delta_points,reason_type,reference_id)
    values(v_order.tenant_id,v_order.customer_id,(v_loyalty->>'points_earned')::integer,'earned',p_order_id);
  end if;
  return p_order_id;
end;
$$ language plpgsql security definer set search_path=public,pg_temp;

revoke all on function public.compute_order_totals(uuid,jsonb,numeric,integer,uuid) from public;
revoke all on function public.quote_sale_order(uuid,jsonb,numeric,integer,uuid) from public;
revoke all on function public.create_sale_order(uuid,uuid,jsonb,numeric,text,jsonb,uuid,integer) from public;
grant execute on function public.compute_order_totals(uuid,jsonb,numeric,integer,uuid) to anon,authenticated;
grant execute on function public.quote_sale_order(uuid,jsonb,numeric,integer,uuid) to anon,authenticated;
grant execute on function public.create_sale_order(uuid,uuid,jsonb,numeric,text,jsonb,uuid,integer) to anon,authenticated;
commit;

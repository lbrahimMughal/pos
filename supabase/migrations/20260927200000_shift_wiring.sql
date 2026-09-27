begin;
-- Preserve legacy login-profile attribution; new staff_id points at the roster.
alter table public.orders rename column staff_id to legacy_user_profile_id;
alter table public.orders add column staff_id uuid references public.staff(id);
alter table public.shifts add constraint shifts_tenant_id_id_key unique(tenant_id,id);
alter table public.orders add column shift_id uuid references public.shifts(id);
alter table public.orders add constraint orders_staff_tenant_fk foreign key(tenant_id,staff_id) references public.staff(tenant_id,id);
alter table public.orders add constraint orders_shift_tenant_fk foreign key(tenant_id,shift_id) references public.shifts(tenant_id,id);
alter table public.refunds add column shift_id uuid references public.shifts(id);
alter table public.refunds add constraint refunds_shift_tenant_fk foreign key(tenant_id,shift_id) references public.shifts(tenant_id,id);
create index orders_shift_idx on public.orders(shift_id);
create index refunds_shift_idx on public.refunds(shift_id);
create index gift_card_ledger_refund_reference_idx on public.gift_card_ledger(tenant_id,reference_id) where reason_type='refund_credit';

create function public.validate_shift_attribution(p_tenant_id uuid,p_location_id uuid,p_staff_id uuid,p_shift_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not coalesce((auth.role()='anon' and p_tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593') or (auth.role()='authenticated' and p_tenant_id=public.auth_tenant_id()),false) then raise exception 'Tenant access denied'; end if;
 if not exists(select 1 from public.locations where id=p_location_id and tenant_id=p_tenant_id) then raise exception 'Location does not belong to this tenant'; end if;
 if p_shift_id is not null then
  perform 1 from public.shifts where id=p_shift_id and tenant_id=p_tenant_id and location_id=p_location_id and status='open' for update;
  if not found then raise exception 'Shift must be open at the order location'; end if;
 end if;
 if p_staff_id is not null and not exists(select 1 from public.staff where id=p_staff_id and tenant_id=p_tenant_id and is_active) then raise exception 'Select active staff from this tenant'; end if;
end;
$$;
revoke all on function public.validate_shift_attribution(uuid,uuid,uuid,uuid) from public;

create function public.quote_shift_close(p_shift_id uuid,p_counted_cash numeric default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.shifts; sales numeric; refunds_cash numeric; expected numeric;
begin
 select * into s from public.shifts where id=p_shift_id;
 if not found then raise exception 'Shift not found'; end if;
 if not coalesce((auth.role()='anon' and s.tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593') or (auth.role()='authenticated' and s.tenant_id=public.auth_tenant_id()),false) then raise exception 'Tenant access denied'; end if;
 if p_counted_cash is not null and (p_counted_cash<0 or p_counted_cash::text in ('NaN','Infinity','-Infinity')) then raise exception 'Counted cash must be finite and non-negative'; end if;
 select coalesce(sum(p.amount),0) into sales from public.payments p join public.orders o on o.id=p.order_id and o.tenant_id=p.tenant_id where o.shift_id=s.id and o.tenant_id=s.tenant_id and p.method='cash';
 -- refund_credit.reference_id is refunds.id, NOT orders.id or gift_cards.id.
 select coalesce(sum(r.total_refunded),0) into refunds_cash from public.refunds r where r.shift_id=s.id and r.tenant_id=s.tenant_id and not exists(select 1 from public.gift_card_ledger g where g.tenant_id=r.tenant_id and g.reference_id=r.id and g.reason_type='refund_credit');
 expected:=s.opening_float+sales-refunds_cash;
 return jsonb_build_object('opening_float',s.opening_float,'cash_sales',sales,'cash_refunds',refunds_cash,'expected_cash',expected,'variance',round(p_counted_cash,2)-expected);
end;
$$;
revoke all on function public.quote_shift_close(uuid,numeric) from public;
grant execute on function public.quote_shift_close(uuid,numeric) to anon,authenticated;
create or replace function public.close_shift(p_shift_id uuid,p_counted_cash numeric,p_notes text default null)
returns public.shifts language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.shifts; totals jsonb;
begin
 select * into s from public.shifts where id=p_shift_id for update;
 if not found then raise exception 'Shift not found'; end if;
 totals:=public.quote_shift_close(p_shift_id,p_counted_cash);
 if s.status<>'open' then raise exception 'Shift is not open'; end if;
 if p_counted_cash is null then raise exception 'Counted cash is required'; end if;
 update public.shifts set expected_cash=(totals->>'expected_cash')::numeric,counted_cash=round(p_counted_cash,2),variance=(totals->>'variance')::numeric,status='closed',closed_at=now(),notes=nullif(btrim(p_notes),'') where id=p_shift_id returning * into s;
 return s;
end;
$$;

drop function public.create_sale_order(uuid,uuid,jsonb,numeric,text,jsonb,uuid,integer);
drop function public.hold_order(uuid,uuid,jsonb,numeric,text,uuid);
drop function public.refund_order_items(uuid,jsonb,text,boolean);
drop function public.void_order(uuid,text);
create or replace function create_sale_order(
  p_tenant_id uuid,
  p_location_id uuid,
  p_cart jsonb,                        -- [{item_id, qty, unit_price, discount_amount, variant_id?}]
  p_order_discount numeric default 0,
  p_discount_reason text default null,
  p_payments jsonb default '[]'::jsonb, -- [{method, amount, gift_card_code?}]
  p_customer_id uuid default null,
  p_points_redeemed integer default 0,
  p_staff_id uuid default null,
  p_shift_id uuid default null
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
  perform public.validate_shift_attribution(p_tenant_id,p_location_id,p_staff_id,p_shift_id);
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
    subtotal, tax, discount, total, discount_reason, customer_id, staff_id, shift_id
  ) values (
    p_tenant_id, p_location_id, 'sale', 'completed',
    v_subtotal, v_tax, (v_totals->>'order_discount')::numeric, v_total, p_discount_reason, p_customer_id, p_staff_id, p_shift_id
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

  -- Debit gift cards inside this same transaction; any failure rolls the sale back.
  perform public.redeem_gift_card_payments(p_tenant_id, v_order_id, p_payments);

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
  p_customer_id uuid default null,
  p_staff_id uuid default null,
  p_shift_id uuid default null
) returns uuid as $$
declare
  v_order_id uuid;
  v_totals jsonb;
  v_subtotal numeric;
  v_tax numeric;
  v_total numeric;
  v_elem jsonb;
begin
  perform public.validate_shift_attribution(p_tenant_id,p_location_id,p_staff_id,p_shift_id);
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
    subtotal, tax, discount, total, discount_reason, customer_id, staff_id, shift_id
  ) values (
    p_tenant_id, p_location_id, 'sale', 'held',
    v_subtotal, v_tax, p_order_discount, v_total, p_discount_reason, p_customer_id, p_staff_id, p_shift_id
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

create function public.refund_order_items(
  p_order_id uuid,
  p_lines jsonb,
  p_reason text default null,
  p_issue_as_store_credit boolean default false,
  p_shift_id uuid default null
) returns uuid as $$
declare
  v_order record;
  v_refund_id uuid;
  v_elem jsonb;
  v_order_item_id uuid;
  v_qty_refunded numeric;
  v_original_qty numeric;
  v_unit_price numeric;
  v_discount_amount numeric;
  v_already_refunded numeric;
  v_remaining numeric;
  v_per_unit_net numeric;
  v_line_amount numeric;
  v_total_refunded numeric := 0;
  v_all_fully_refunded boolean := true;
  v_item_id uuid;
  v_card_id uuid;
begin
  select * into v_order
  from orders
  where id = p_order_id and status in ('completed', 'partially_refunded') for update;

  if v_order is null then
    raise exception 'Order % cannot be refunded (status must be completed or partially_refunded)', p_order_id;
  end if;

  perform public.validate_shift_attribution(v_order.tenant_id,v_order.location_id,null,p_shift_id);

  -- Fail fast: credit cannot be issued to an anonymous order.
  if p_issue_as_store_credit and v_order.customer_id is null then
    raise exception 'Cannot issue store credit: order % has no customer attached', p_order_id;
  end if;

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_order_item_id := (v_elem->>'order_item_id')::uuid;
    v_qty_refunded := (v_elem->>'qty_refunded')::numeric;

    if v_qty_refunded <= 0 then
      continue;
    end if;

    select qty, unit_price, discount_amount
    into v_original_qty, v_unit_price, v_discount_amount
    from order_items
    where id = v_order_item_id and order_id = p_order_id;

    if v_original_qty is null then
      raise exception 'Order item % does not belong to order %', v_order_item_id, p_order_id;
    end if;

    select coalesce(sum(ri.qty_refunded), 0)
    into v_already_refunded
    from refund_items ri
    join refunds r on r.id = ri.refund_id
    where ri.order_item_id = v_order_item_id
      and r.order_id = p_order_id;

    v_remaining := v_original_qty - v_already_refunded;

    if v_qty_refunded > v_remaining then
      raise exception 'Cannot refund % of item %; only % remain refundable',
        v_qty_refunded, v_order_item_id, v_remaining;
    end if;

    v_per_unit_net := (v_original_qty * v_unit_price - v_discount_amount) / v_original_qty;
    v_line_amount := round(v_qty_refunded * v_per_unit_net, 2);
    v_total_refunded := v_total_refunded + v_line_amount;
  end loop;

  if v_total_refunded <= 0 then
    raise exception 'Refund total must be greater than 0';
  end if;

  insert into refunds (tenant_id, order_id, reason, total_refunded, shift_id)
  values (v_order.tenant_id, p_order_id, p_reason, v_total_refunded, p_shift_id)
  returning id into v_refund_id;

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_order_item_id := (v_elem->>'order_item_id')::uuid;
    v_qty_refunded := (v_elem->>'qty_refunded')::numeric;

    if v_qty_refunded <= 0 then
      continue;
    end if;

    select qty, unit_price, discount_amount, item_id
    into v_original_qty, v_unit_price, v_discount_amount, v_item_id
    from order_items
    where id = v_order_item_id and order_id = p_order_id;

    v_per_unit_net := (v_original_qty * v_unit_price - v_discount_amount) / v_original_qty;
    v_line_amount := round(v_qty_refunded * v_per_unit_net, 2);

    insert into refund_items (refund_id, order_item_id, qty_refunded, amount_refunded)
    values (v_refund_id, v_order_item_id, v_qty_refunded, v_line_amount);

    insert into stock_ledger (tenant_id, location_id, item_id, delta_qty, reason_type, reference_id)
    values (v_order.tenant_id, v_order.location_id, v_item_id, v_qty_refunded, 'return', v_refund_id);
  end loop;

  if p_issue_as_store_credit then
    -- Reuse the customer's single store-credit account; create it on first refund.
    select id into v_card_id
    from public.gift_cards
    where tenant_id = v_order.tenant_id and customer_id = v_order.customer_id and code is null;

    if v_card_id is null then
      insert into public.gift_cards (tenant_id, customer_id)
      values (v_order.tenant_id, v_order.customer_id)
      returning id into v_card_id;
    end if;

    insert into public.gift_card_ledger (tenant_id, gift_card_id, delta_amount, reason_type, reference_id)
    values (v_order.tenant_id, v_card_id, v_total_refunded, 'refund_credit', v_refund_id);
  end if;

  select not exists (
    select 1
    from order_items oi
    where oi.order_id = p_order_id
      and (
        oi.qty - coalesce(
          (select sum(ri.qty_refunded)
           from refund_items ri
           join refunds r on r.id = ri.refund_id
           where ri.order_item_id = oi.id and r.order_id = p_order_id),
          0
        ) > 0
      )
  ) into v_all_fully_refunded;

  update orders
  set status = case when v_all_fully_refunded then 'refunded' else 'partially_refunded' end
  where id = p_order_id;

  return v_refund_id;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create or replace function void_order(
  p_order_id uuid,
  p_reason text default null,
  p_shift_id uuid default null
) returns void as $$
declare
  v_order record;
  v_id uuid;
begin
  select * into v_order
  from orders
  where id = p_order_id and status = 'completed' for update;

  if v_order is null then
    raise exception 'Order % is not completed and cannot be voided', p_order_id;
  end if;

  perform public.validate_shift_attribution(v_order.tenant_id,v_order.location_id,null,p_shift_id);

  update orders
  set status = 'voided'
  where id = p_order_id and status = 'completed'
  returning id into v_id;

  -- Reverse stock for every item that was sold.
  insert into stock_ledger (tenant_id, location_id, item_id, delta_qty, reason_type, reference_id)
  select v_order.tenant_id, v_order.location_id, oi.item_id, oi.qty, 'return', p_order_id
  from order_items oi
  where oi.order_id = p_order_id;

  -- Record the void in refunds history.
  insert into refunds (tenant_id, order_id, reason, total_refunded, shift_id)
  values (v_order.tenant_id, p_order_id, coalesce(p_reason, 'Order voided'), v_order.total, p_shift_id);
end;
$$ language plpgsql security definer set search_path=public,pg_temp;

create or replace function resume_and_complete_held_order(
  p_order_id uuid,
  p_payments jsonb                       -- [{method, amount, gift_card_code?}]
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

  -- Serialize with close, but permit completion after close and retain original attribution.
  if v_order.shift_id is not null then
    perform 1 from public.shifts where id=v_order.shift_id for update;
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

  perform public.redeem_gift_card_payments(v_order.tenant_id, p_order_id, p_payments);

  if v_order.customer_id is not null then
    insert into public.loyalty_ledger(tenant_id,customer_id,delta_points,reason_type,reference_id)
    values(v_order.tenant_id,v_order.customer_id,(v_loyalty->>'points_earned')::integer,'earned',p_order_id);
  end if;
  return p_order_id;
end;
$$ language plpgsql security definer set search_path=public,pg_temp;
revoke all on function public.create_sale_order(uuid,uuid,jsonb,numeric,text,jsonb,uuid,integer,uuid,uuid) from public;
grant execute on function public.create_sale_order(uuid,uuid,jsonb,numeric,text,jsonb,uuid,integer,uuid,uuid) to anon,authenticated;
revoke all on function public.hold_order(uuid,uuid,jsonb,numeric,text,uuid,uuid,uuid) from public;
grant execute on function public.hold_order(uuid,uuid,jsonb,numeric,text,uuid,uuid,uuid) to anon,authenticated;
revoke all on function public.refund_order_items(uuid,jsonb,text,boolean,uuid) from public;
grant execute on function public.refund_order_items(uuid,jsonb,text,boolean,uuid) to anon,authenticated;
revoke all on function public.void_order(uuid,text,uuid) from public;
grant execute on function public.void_order(uuid,text,uuid) to anon,authenticated;
commit;

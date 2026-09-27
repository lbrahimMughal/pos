begin;

-- Gift cards (code-based, shareable) and store credit (same mechanism, tied to a
-- customer, code is null). Balance is a derived cache of gift_card_ledger, exactly
-- like customers.loyalty_points is for loyalty_ledger.

create table public.gift_cards (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  customer_id uuid references public.customers(id),
  code text unique,
  balance numeric(12,2) not null default 0 check (balance >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique(tenant_id,id),
  check (code is not null or customer_id is not null),
  check (code is null or length(btrim(code)) > 0)
);
-- One store-credit account per customer; shareable cards are unique by code.
create unique index gift_cards_store_credit_uidx on public.gift_cards(tenant_id,customer_id)
  where code is null;
create index gift_cards_customer_idx on public.gift_cards(tenant_id,customer_id);

alter table public.gift_cards enable row level security;
create policy "tenant isolation" on public.gift_cards for select to authenticated
  using(tenant_id=public.auth_tenant_id());
create policy "TEMP_DEMO_public_read" on public.gift_cards for select to anon
  using(tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593');
-- Balances are money: client access is read-only, all writes go through transactional RPCs.
revoke all on public.gift_cards from anon, authenticated;
grant select on public.gift_cards to anon, authenticated;

create table public.gift_card_ledger (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  gift_card_id uuid not null references public.gift_cards(id),
  delta_amount numeric(12,2) not null,
  reason_type text not null check (reason_type in ('issued','redeemed','refund_credit','adjustment')),
  reference_id uuid,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, gift_card_id) references public.gift_cards(tenant_id,id),
  check (delta_amount <> 0 and delta_amount::text not in ('NaN','Infinity','-Infinity')),
  check ((reason_type in ('issued','refund_credit') and delta_amount > 0)
    or (reason_type = 'redeemed' and delta_amount < 0)
    or reason_type = 'adjustment')
);
create index gift_card_ledger_card_idx on public.gift_card_ledger(tenant_id,gift_card_id,created_at desc);
-- Idempotency: one ledger entry per reason per reference per card.
create unique index gift_card_ledger_reference_uidx on public.gift_card_ledger(gift_card_id,reference_id,reason_type)
  where reference_id is not null;

alter table public.gift_card_ledger enable row level security;
create policy "tenant isolation" on public.gift_card_ledger for select to authenticated
  using (tenant_id = public.auth_tenant_id());
create policy "TEMP_DEMO_public_read" on public.gift_card_ledger for select to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');
revoke all on public.gift_card_ledger from anon, authenticated;
grant select on public.gift_card_ledger to anon, authenticated;

-- Serialize ledger writes and rebuild the cached balance from the source of truth.
create function public.apply_gift_card_ledger() returns trigger language plpgsql security definer
set search_path=public,pg_temp as $$
declare v_balance numeric;
begin
  perform 1 from public.gift_cards where id=new.gift_card_id and tenant_id=new.tenant_id for update;
  if not found then raise exception 'Gift card does not belong to this tenant'; end if;
  select coalesce(sum(delta_amount),0) + new.delta_amount into v_balance
  from public.gift_card_ledger where gift_card_id=new.gift_card_id and tenant_id=new.tenant_id;
  if v_balance < 0 then raise exception 'Insufficient gift card balance'; end if;
  update public.gift_cards set balance=v_balance where id=new.gift_card_id and tenant_id=new.tenant_id;
  return new;
end $$;
revoke all on function public.apply_gift_card_ledger() from public;
create trigger gift_card_ledger_cache before insert on public.gift_card_ledger
  for each row execute function public.apply_gift_card_ledger();

-- Allow gift cards as a payment method.
do $$
declare v_name text;
begin
  select con.conname into v_name
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public' and rel.relname = 'payments'
    and con.contype = 'c' and con.conname like 'payments\_method%';
  if v_name is not null then
    execute format('alter table public.payments drop constraint %I', v_name);
  end if;
end $$;
alter table public.payments add constraint payments_method_check
  check (method in ('cash','card','other','gift_card'));

-- Sell a gift card (p_code set, customer optional) or top up store credit
-- (p_customer_id set, p_code null; reuses the customer's one credit account).
create or replace function public.issue_gift_card(
  p_tenant_id uuid,
  p_amount numeric,
  p_customer_id uuid default null,
  p_code text default null
) returns uuid as $$
declare
  v_card_id uuid;
  v_code text;
begin
  if not coalesce(((auth.role() = 'anon' and p_tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
    or (auth.role() = 'authenticated' and p_tenant_id = public.auth_tenant_id())), false) then
    raise exception 'Tenant access denied';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount::text in ('NaN','Infinity','-Infinity') then
    raise exception 'Gift card amount must be positive';
  end if;
  if p_customer_id is not null and not exists (
    select 1 from public.customers where id = p_customer_id and tenant_id = p_tenant_id
  ) then
    raise exception 'Customer does not belong to this tenant';
  end if;
  v_code := nullif(btrim(coalesce(p_code, '')), '');
  if v_code is null and p_customer_id is null then
    raise exception 'A gift card requires a code; store credit requires a customer';
  end if;

  if v_code is null then
    select id into v_card_id from public.gift_cards
    where tenant_id = p_tenant_id and customer_id = p_customer_id and code is null;
  end if;

  if v_card_id is null then
    insert into public.gift_cards (tenant_id, customer_id, code)
    values (p_tenant_id, p_customer_id, v_code)
    returning id into v_card_id;
  end if;

  insert into public.gift_card_ledger (tenant_id, gift_card_id, delta_amount, reason_type)
  values (p_tenant_id, v_card_id, p_amount, 'issued');

  return v_card_id;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Shared redemption logic: validate every gift_card payment line and debit the cards
-- inside the caller's transaction. Amounts are aggregated per code so one card is
-- debited once per order (keeps the reference idempotency index happy).
create function public.redeem_gift_card_payments(
  p_tenant_id uuid,
  p_order_id uuid,
  p_payments jsonb                 -- [{method, amount, gift_card_code?}]
) returns void as $$
declare
  v_pay record;
  v_card_id uuid;
  v_card_active boolean;
  v_card_balance numeric;
begin
  for v_pay in
    select p->>'gift_card_code' as code, round(sum((p->>'amount')::numeric), 2) as amount
    from jsonb_array_elements(p_payments) as p
    where p->>'method' = 'gift_card'
    group by 1
  loop
    if v_pay.code is null or length(btrim(v_pay.code)) = 0 then
      raise exception 'Gift card payment requires a code';
    end if;
    if v_pay.amount <= 0 or v_pay.amount::text in ('NaN','Infinity','-Infinity') then
      raise exception 'Gift card payment amount must be positive';
    end if;
    select id, is_active, balance into v_card_id, v_card_active, v_card_balance
    from public.gift_cards
    where tenant_id = p_tenant_id and code = v_pay.code
    for update;
    if not found then
      raise exception 'Gift card not found: %', v_pay.code;
    end if;
    if not v_card_active then
      raise exception 'Gift card % is inactive', v_pay.code;
    end if;
    if v_card_balance < v_pay.amount then
      raise exception 'Gift card % has insufficient balance: % remaining, % requested',
        v_pay.code, v_card_balance, v_pay.amount;
    end if;
    insert into public.gift_card_ledger (tenant_id, gift_card_id, delta_amount, reason_type, reference_id)
    values (p_tenant_id, v_card_id, -v_pay.amount, 'redeemed', p_order_id);
  end loop;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;
revoke all on function public.redeem_gift_card_payments(uuid,uuid,jsonb) from public;

create or replace function create_sale_order(
  p_tenant_id uuid,
  p_location_id uuid,
  p_cart jsonb,                        -- [{item_id, qty, unit_price, discount_amount, variant_id?}]
  p_order_discount numeric default 0,
  p_discount_reason text default null,
  p_payments jsonb default '[]'::jsonb, -- [{method, amount, gift_card_code?}]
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

-- Refund: p_issue_as_store_credit credits the customer's store-credit account
-- IN ADDITION TO the normal refunds row, so refund history stays intact.
drop function public.refund_order_items(uuid,jsonb,text);
create function public.refund_order_items(
  p_order_id uuid,
  p_lines jsonb,
  p_reason text default null,
  p_issue_as_store_credit boolean default false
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
  where id = p_order_id and status in ('completed', 'partially_refunded');

  if v_order is null then
    raise exception 'Order % cannot be refunded (status must be completed or partially_refunded)', p_order_id;
  end if;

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

  insert into refunds (tenant_id, order_id, reason, total_refunded)
  values (v_order.tenant_id, p_order_id, p_reason, v_total_refunded)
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

grant execute on function public.issue_gift_card(uuid,numeric,uuid,text) to anon, authenticated;
grant execute on function public.refund_order_items(uuid,jsonb,text,boolean) to anon;

commit;

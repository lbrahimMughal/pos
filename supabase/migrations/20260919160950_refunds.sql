-- Tier 1 checkout: voids and refunds for completed orders.

-- 1. Expand order statuses to cover refund lifecycle.
alter table orders drop constraint orders_status_check;
alter table orders add constraint orders_status_check
  check (status in ('open','completed','voided','held','refunded','partially_refunded'));

-- 2. Refund transaction header (one order can have multiple partial refunds).
create table refunds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  order_id uuid not null references orders(id),
  reason text,
  total_refunded numeric(12,2) not null check (total_refunded > 0),
  created_at timestamptz not null default now()
);

alter table refunds enable row level security;

create policy "tenant isolation" on refunds
  for all using (tenant_id = auth_tenant_id());

create policy "TEMP_DEMO_public_read_write" on refunds
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

-- 3. Refund line items.
create table refund_items (
  id uuid primary key default gen_random_uuid(),
  refund_id uuid not null references refunds(id) on delete cascade,
  order_item_id uuid not null references order_items(id),
  qty_refunded numeric(12,3) not null check (qty_refunded > 0),
  amount_refunded numeric(12,2) not null
);

alter table refund_items enable row level security;

create policy "tenant isolation via refund" on refund_items
  for all using (
    exists (
      select 1 from refunds
      where refunds.id = refund_items.refund_id
        and refunds.tenant_id = auth_tenant_id()
    )
  );

create policy "TEMP_DEMO_public_read_write" on refund_items
  for all to anon
  using (
    exists (
      select 1 from refunds
      where refunds.id = refund_items.refund_id
        and refunds.tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
    )
  )
  with check (
    exists (
      select 1 from refunds
      where refunds.id = refund_items.refund_id
        and refunds.tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
    )
  );

-- 4. Void a completed order. Reverses stock (reason_type 'return' is the closest
-- semantic match in the existing check constraint; a void is effectively a same-day
-- return of everything). Records the reversal as a refunds row so voids are visible
-- in refund history.
create or replace function void_order(
  p_order_id uuid,
  p_reason text default null
) returns void as $$
declare
  v_order record;
  v_id uuid;
begin
  select * into v_order
  from orders
  where id = p_order_id and status = 'completed';

  if v_order is null then
    raise exception 'Order % is not completed and cannot be voided', p_order_id;
  end if;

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
  insert into refunds (tenant_id, order_id, reason, total_refunded)
  values (v_order.tenant_id, p_order_id, coalesce(p_reason, 'Order voided'), v_order.total);
end;
$$ language plpgsql security definer;

-- 5. Refund some or all line items from a completed/partially-refunded order.
-- p_lines: [{order_item_id, qty_refunded}]
create or replace function refund_order_items(
  p_order_id uuid,
  p_lines jsonb,
  p_reason text default null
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
begin
  select * into v_order
  from orders
  where id = p_order_id and status in ('completed', 'partially_refunded');

  if v_order is null then
    raise exception 'Order % cannot be refunded (status must be completed or partially_refunded)', p_order_id;
  end if;

  -- First pass: validate quantities and compute totals.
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

    -- Per-unit net after that line's original discount.
    v_per_unit_net := (v_original_qty * v_unit_price - v_discount_amount) / v_original_qty;
    v_line_amount := round(v_qty_refunded * v_per_unit_net, 2);
    v_total_refunded := v_total_refunded + v_line_amount;
  end loop;

  if v_total_refunded <= 0 then
    raise exception 'Refund total must be greater than 0';
  end if;

  -- Create the refund header.
  insert into refunds (tenant_id, order_id, reason, total_refunded)
  values (v_order.tenant_id, p_order_id, p_reason, v_total_refunded)
  returning id into v_refund_id;

  -- Second pass: write refund_items and stock reversals.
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

  -- Update order status based on whether every line is now fully refunded.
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
$$ language plpgsql security definer;

-- 6. Grants for the anon client.
grant execute on function void_order(uuid, text) to anon;
grant execute on function refund_order_items(uuid, jsonb, text) to anon;

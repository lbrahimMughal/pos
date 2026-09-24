-- Held (parked) orders: allow a cart to be saved mid-sale and resumed later
-- without decrementing stock until the sale actually completes.

-- 1. Add 'held' to the order status enum.
alter table orders drop constraint orders_status_check;
alter table orders add constraint orders_status_check check (status in ('open','completed','voided','held'));

-- 2. RPC: save a cart as a held order. Reuses compute_order_totals, inserts the
-- order and order_items, but does NOT touch stock_ledger or payments.
create or replace function hold_order(
  p_tenant_id uuid,
  p_location_id uuid,
  p_cart jsonb,                        -- [{item_id, qty, unit_price, discount_amount}]
  p_order_discount numeric default 0,
  p_discount_reason text default null
) returns uuid as $$
declare
  v_order_id uuid;
  v_totals jsonb;
  v_subtotal numeric;
  v_tax numeric;
  v_total numeric;
  v_elem jsonb;
begin
  v_totals := compute_order_totals(p_tenant_id, p_cart, p_order_discount);
  v_subtotal := (v_totals->>'subtotal')::numeric;
  v_tax := (v_totals->>'tax')::numeric;
  v_total := (v_totals->>'total')::numeric;

  insert into orders (
    tenant_id, location_id, order_type, status,
    subtotal, tax, discount, total, discount_reason
  ) values (
    p_tenant_id, p_location_id, 'sale', 'held',
    v_subtotal, v_tax, p_order_discount, v_total, p_discount_reason
  ) returning id into v_order_id;

  for v_elem in select * from jsonb_array_elements(p_cart) loop
    insert into order_items (order_id, item_id, qty, unit_price, discount_amount)
    values (
      v_order_id,
      (v_elem->>'item_id')::uuid,
      (v_elem->>'qty')::numeric,
      (v_elem->>'unit_price')::numeric,
      coalesce((v_elem->>'discount_amount')::numeric, 0)
    );
  end loop;

  return v_order_id;
end;
$$ language plpgsql security definer;

-- 3. RPC: complete a held order. Re-validates payments, marks the order
-- completed, inserts stock_ledger rows (stock is decremented only at completion
-- time), and inserts payments. All in one transaction.
--
-- NOTE: Because stock is not reserved while an order is held, overselling a
-- held item is a known and accepted limitation for this iteration. Future work
-- may add reservation/availability checks here.
create or replace function resume_and_complete_held_order(
  p_order_id uuid,
  p_payments jsonb                       -- [{method, amount}]
) returns uuid as $$
declare
  v_order record;
  v_payments_total numeric;
begin
  select * into v_order
  from orders
  where id = p_order_id and status = 'held';

  if v_order is null then
    raise exception 'Held order % not found', p_order_id;
  end if;

  select coalesce(sum((p->>'amount')::numeric), 0) into v_payments_total
  from jsonb_array_elements(p_payments) as p;

  if abs(v_payments_total - v_order.total) > 0.01 then
    raise exception 'Payments total (%) does not match order total (%)',
      v_payments_total, v_order.total;
  end if;

  update orders set status = 'completed' where id = p_order_id;

  insert into stock_ledger (tenant_id, location_id, item_id, delta_qty, reason_type, reference_id)
  select v_order.tenant_id, v_order.location_id, oi.item_id, -oi.qty, 'sale', p_order_id
  from order_items oi
  where oi.order_id = p_order_id;

  insert into payments (tenant_id, order_id, method, amount)
  select v_order.tenant_id, p_order_id, p->>'method', (p->>'amount')::numeric
  from jsonb_array_elements(p_payments) as p;

  return p_order_id;
end;
$$ language plpgsql security definer;

-- 4. RPC: abandon a held order. Only works while status = 'held'.
create or replace function cancel_held_order(p_order_id uuid) returns void as $$
declare
  v_id uuid;
begin
  update orders
  set status = 'voided'
  where id = p_order_id and status = 'held'
  returning id into v_id;

  if v_id is null then
    raise exception 'Order % is not held or does not exist', p_order_id;
  end if;
end;
$$ language plpgsql security definer;

-- 5. Grants for the anon client.
grant execute on function hold_order(uuid, uuid, jsonb, numeric, text) to anon;
grant execute on function resume_and_complete_held_order(uuid, jsonb) to anon;
grant execute on function cancel_held_order(uuid) to anon;

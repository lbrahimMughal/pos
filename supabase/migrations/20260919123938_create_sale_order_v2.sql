-- Tier 1 checkout: rewrite create_sale_order to support order-level discounts,
-- per-line discounts, per-category tax via tax_rates, and split-tender payments.
-- The signature changes, so CREATE OR REPLACE would leave the old overload in
-- place — drop it explicitly first (the old migration file is left untouched).
drop function if exists create_sale_order(uuid, jsonb, numeric, numeric, numeric, numeric);

create or replace function create_sale_order(
  p_tenant_id uuid,
  p_location_id uuid,
  p_cart jsonb,                        -- [{item_id, qty, unit_price, discount_amount}]
  p_order_discount numeric default 0,
  p_discount_reason text default null,
  p_payments jsonb default '[]'::jsonb -- [{method, amount}]
) returns uuid as $$
declare
  v_order_id uuid;
  v_elem jsonb;
  v_item_id uuid;
  v_category_id uuid;
  v_rate numeric;
  v_qty numeric;
  v_unit_price numeric;
  v_line_discount numeric;
  v_line_subtotal numeric;
  v_subtotal numeric := 0;
  v_tax numeric := 0;
  v_total numeric;
  v_payments_total numeric;
begin
  -- 1 + 2. Per-line: resolve applicable tax rate (category rate, else tenant
  -- default where category_id is null, else 0) and accumulate totals.
  for v_elem in select * from jsonb_array_elements(p_cart) loop
    v_item_id := (v_elem->>'item_id')::uuid;
    v_qty := (v_elem->>'qty')::numeric;
    v_unit_price := (v_elem->>'unit_price')::numeric;
    v_line_discount := coalesce((v_elem->>'discount_amount')::numeric, 0);

    select category_id into v_category_id
    from items
    where id = v_item_id and tenant_id = p_tenant_id;

    -- null v_category_id (uncategorized item) falls through to the default rate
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
  end loop;

  -- 3. Order totals; a negative total means a data-entry error, not a free sale.
  v_total := v_subtotal - p_order_discount + v_tax;
  if v_total < 0 then
    raise exception 'Order total cannot be negative: subtotal % minus order discount % plus tax % = %',
      v_subtotal, p_order_discount, v_tax, v_total;
  end if;

  -- 4. Payments must cover the total (small tolerance for numeric rounding).
  select coalesce(sum((p->>'amount')::numeric), 0) into v_payments_total
  from jsonb_array_elements(p_payments) as p;

  if abs(v_payments_total - v_total) > 0.01 then
    raise exception 'Payments total (%) does not match order total (%)',
      v_payments_total, v_total;
  end if;

  -- 5. Order row.
  insert into orders (
    tenant_id, location_id, order_type, status,
    subtotal, tax, discount, total, discount_reason
  ) values (
    p_tenant_id, p_location_id, 'sale', 'completed',
    v_subtotal, v_tax, p_order_discount, v_total, p_discount_reason
  ) returning id into v_order_id;

  -- 6 + 7. Line items (with per-line discount) and stock ledger entries.
  for v_elem in select * from jsonb_array_elements(p_cart) loop
    v_item_id := (v_elem->>'item_id')::uuid;
    v_qty := (v_elem->>'qty')::numeric;
    v_unit_price := (v_elem->>'unit_price')::numeric;
    v_line_discount := coalesce((v_elem->>'discount_amount')::numeric, 0);

    insert into order_items (order_id, item_id, qty, unit_price, discount_amount)
    values (v_order_id, v_item_id, v_qty, v_unit_price, v_line_discount);

    insert into stock_ledger (tenant_id, location_id, item_id, delta_qty, reason_type, reference_id)
    values (p_tenant_id, p_location_id, v_item_id, -v_qty, 'sale', v_order_id);
  end loop;

  -- 8. Split-tender payments.
  insert into payments (tenant_id, order_id, method, amount)
  select p_tenant_id, v_order_id, p->>'method', (p->>'amount')::numeric
  from jsonb_array_elements(p_payments) as p;

  return v_order_id;
end;
$$ language plpgsql security definer;

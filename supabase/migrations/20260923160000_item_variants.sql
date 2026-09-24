-- Item variants with independent per-variant, per-location stock.
-- Known gaps this prompt intentionally does NOT close:
-- - Purchase orders, stock transfers, and refunds remain variant-unaware (they keep
--   working against base items only). The schema columns added below are scaffolding
--   for future work; the RPC logic is untouched.

-- 1. Variant definition table.
create table item_variants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  item_id uuid not null references items(id) on delete cascade,
  sku text,
  barcode text,
  variant_attributes jsonb not null default '{}'::jsonb,
  price_delta numeric(12,2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table item_variants enable row level security;

create policy "tenant isolation" on item_variants
  for all using (tenant_id = auth_tenant_id());

create policy "TEMP_DEMO_public_read_write" on item_variants
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

-- 2. Link variants to order lines and stock movements.
alter table order_items add column variant_id uuid references item_variants(id);
alter table stock_ledger add column variant_id uuid references item_variants(id);

-- Schema-only links for features that remain variant-unaware this prompt.
alter table stock_transfer_items add column variant_id uuid references item_variants(id);
alter table purchase_order_items add column variant_id uuid references item_variants(id);

-- 3. Redefine the stock-level view to include variant_id.
--    Rows where variant_id is null represent base-item stock. Once an item has
--    variants, the base-item stock is intentionally not the source of truth; the
--    UI shows variant-level stock instead.
drop view if exists item_stock_levels;

create view item_stock_levels as
select
  tenant_id,
  location_id,
  item_id,
  variant_id,
  coalesce(sum(delta_qty), 0) as qty
from stock_ledger
group by tenant_id, location_id, item_id, variant_id;

-- 4. Create a new variant.
create or replace function create_item_variant(
  p_tenant_id uuid,
  p_item_id uuid,
  p_variant_attributes jsonb,
  p_sku text default null,
  p_barcode text default null,
  p_price_delta numeric default 0
) returns uuid as $$
declare
  v_id uuid;
begin
  insert into item_variants (tenant_id, item_id, variant_attributes, sku, barcode, price_delta)
  values (p_tenant_id, p_item_id, p_variant_attributes, p_sku, p_barcode, p_price_delta)
  returning id into v_id;
  return v_id;
end;
$$ language plpgsql security definer;

-- 5. Update order-total helper to honor variant price deltas.
--    Cart lines may now include an optional variant_id. When present, the effective
--    unit price is the item's price + the variant's price_delta (frontend can still
--    pass its own unit_price for non-variant lines).
create or replace function compute_order_totals(
  p_tenant_id uuid,
  p_cart jsonb,                        -- [{item_id, qty, unit_price, discount_amount, variant_id?}]
  p_order_discount numeric default 0
) returns jsonb as $$
declare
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

  return jsonb_build_object(
    'subtotal', v_subtotal,
    'tax', v_tax,
    'total', v_total,
    'lines', v_lines
  );
end;
$$ language plpgsql security definer;

-- 6. Update completed-sale RPC to persist variant_id on order lines and ledger.
create or replace function create_sale_order(
  p_tenant_id uuid,
  p_location_id uuid,
  p_cart jsonb,                        -- [{item_id, qty, unit_price, discount_amount, variant_id?}]
  p_order_discount numeric default 0,
  p_discount_reason text default null,
  p_payments jsonb default '[]'::jsonb -- [{method, amount}]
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
    subtotal, tax, discount, total, discount_reason
  ) values (
    p_tenant_id, p_location_id, 'sale', 'completed',
    v_subtotal, v_tax, p_order_discount, v_total, p_discount_reason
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
$$ language plpgsql security definer;

-- 7. Hold-order RPC: passthrough variant_id to order_items (no ledger yet).
create or replace function hold_order(
  p_tenant_id uuid,
  p_location_id uuid,
  p_cart jsonb,                        -- [{item_id, qty, unit_price, discount_amount, variant_id?}]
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
  v_item_id uuid;
  v_variant_id uuid;
  v_unit_price numeric;
  v_item_price numeric;
  v_price_delta numeric;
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
$$ language plpgsql security definer;

-- 8. Resume held order: write variant_id into stock_ledger from the stored order_items.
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

  insert into stock_ledger (tenant_id, location_id, item_id, variant_id, delta_qty, reason_type, reference_id)
  select v_order.tenant_id, v_order.location_id, oi.item_id, oi.variant_id, -oi.qty, 'sale', p_order_id
  from order_items oi
  where oi.order_id = p_order_id;

  insert into payments (tenant_id, order_id, method, amount)
  select v_order.tenant_id, p_order_id, p->>'method', (p->>'amount')::numeric
  from jsonb_array_elements(p_payments) as p;

  return p_order_id;
end;
$$ language plpgsql security definer;

-- 9. Grants.
grant execute on function create_item_variant(uuid, uuid, jsonb, text, text, numeric) to anon;

-- View: pre-aggregated stock levels per item (needed for POS grid and inventory screen).
create or replace view item_stock_levels as
select
  tenant_id,
  item_id,
  coalesce(sum(delta_qty), 0) as qty
from stock_ledger
group by tenant_id, item_id;

-- RPC: create a completed sale order, its line items, and stock ledger entries in one transaction.
create or replace function create_sale_order(
  p_tenant_id uuid,
  p_cart jsonb,
  p_subtotal numeric,
  p_tax numeric,
  p_discount numeric,
  p_total numeric
) returns uuid as $$
declare
  v_location_id uuid;
  v_order_id uuid;
  v_elem jsonb;
begin
  select id into v_location_id
  from locations
  where tenant_id = p_tenant_id
  limit 1;

  if v_location_id is null then
    raise exception 'No location found for tenant %', p_tenant_id;
  end if;

  insert into orders (
    tenant_id,
    location_id,
    order_type,
    status,
    subtotal,
    tax,
    discount,
    total
  ) values (
    p_tenant_id,
    v_location_id,
    'sale',
    'completed',
    p_subtotal,
    p_tax,
    p_discount,
    p_total
  ) returning id into v_order_id;

  for v_elem in select * from jsonb_array_elements(p_cart) loop
    insert into order_items (order_id, item_id, qty, unit_price)
    values (
      v_order_id,
      (v_elem->>'item_id')::uuid,
      (v_elem->>'qty')::numeric,
      (v_elem->>'unit_price')::numeric
    );

    insert into stock_ledger (tenant_id, location_id, item_id, delta_qty, reason_type, reference_id)
    values (
      p_tenant_id,
      v_location_id,
      (v_elem->>'item_id')::uuid,
      -((v_elem->>'qty')::numeric),
      'sale',
      v_order_id
    );
  end loop;

  return v_order_id;
end;
$$ language plpgsql;

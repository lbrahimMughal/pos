-- Fix: snapshot system_qty must default to 0 when item_stock_levels has no row yet.
create or replace function create_stock_take(
  p_tenant_id uuid,
  p_location_id uuid,
  p_items jsonb,
  p_notes text default null
) returns uuid as $$
declare
  v_take_id uuid;
  v_elem jsonb;
  v_item_id uuid;
  v_variant_id uuid;
  v_system_qty numeric;
begin
  insert into stock_takes (tenant_id, location_id, status, notes)
  values (p_tenant_id, p_location_id, 'draft', p_notes)
  returning id into v_take_id;

  for v_elem in select * from jsonb_array_elements(p_items) loop
    v_item_id := (v_elem->>'item_id')::uuid;
    v_variant_id := nullif(v_elem->>'variant_id', '')::uuid;

    select coalesce((
      select qty from item_stock_levels
      where tenant_id = p_tenant_id
        and location_id = p_location_id
        and item_id = v_item_id
        and (variant_id is not distinct from v_variant_id)
    ), 0) into v_system_qty;

    insert into stock_take_lines (stock_take_id, item_id, variant_id, system_qty)
    values (v_take_id, v_item_id, v_variant_id, v_system_qty);
  end loop;

  if not exists (select 1 from stock_take_lines where stock_take_id = v_take_id) then
    raise exception 'No valid items provided for stock take';
  end if;

  return v_take_id;
end;
$$ language plpgsql security definer;

grant execute on function create_stock_take(uuid, uuid, jsonb, text) to anon;

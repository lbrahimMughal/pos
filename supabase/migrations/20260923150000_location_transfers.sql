-- Location-aware stock + inter-location transfers.

-- 1. Fix the stock-level view so it aggregates per location, not across all locations.
--    The previous version grouped only by tenant_id/item_id, which made every location
--    see the same cross-location total. This rewrite is the foundation for all
--    per-location stock features (POS, inventory, transfers).
--    Drop + recreate because adding a column changes the view's column-name mapping,
--    which CREATE OR REPLACE VIEW does not allow.
drop view if exists item_stock_levels;

create view item_stock_levels as
select
  tenant_id,
  location_id,
  item_id,
  coalesce(sum(delta_qty), 0) as qty
from stock_ledger
group by tenant_id, location_id, item_id;

-- 2. Stock transfer header.
create table stock_transfers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  from_location_id uuid not null references locations(id),
  to_location_id uuid not null references locations(id),
  status text not null default 'pending' check (status in ('pending','completed','cancelled')),
  notes text,
  created_at timestamptz not null default now(),
  constraint no_self_transfer check (from_location_id != to_location_id)
);

alter table stock_transfers enable row level security;

create policy "tenant isolation" on stock_transfers
  for all using (tenant_id = auth_tenant_id());

create policy "TEMP_DEMO_public_read_write" on stock_transfers
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

-- 3. Stock transfer line items.
create table stock_transfer_items (
  id uuid primary key default gen_random_uuid(),
  stock_transfer_id uuid not null references stock_transfers(id) on delete cascade,
  item_id uuid not null references items(id),
  qty numeric(12,3) not null check (qty > 0)
);

alter table stock_transfer_items enable row level security;

create policy "tenant isolation via transfer" on stock_transfer_items
  for all using (
    exists (
      select 1 from stock_transfers
      where stock_transfers.id = stock_transfer_items.stock_transfer_id
        and stock_transfers.tenant_id = auth_tenant_id()
    )
  );

create policy "TEMP_DEMO_public_read_write" on stock_transfer_items
  for all to anon
  using (
    exists (
      select 1 from stock_transfers
      where stock_transfers.id = stock_transfer_items.stock_transfer_id
        and stock_transfers.tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
    )
  )
  with check (
    exists (
      select 1 from stock_transfers
      where stock_transfers.id = stock_transfer_items.stock_transfer_id
        and stock_transfers.tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
    )
  );

-- 4. Create a pending stock transfer, validating available stock at the origin.
-- p_lines: [{item_id, qty}]
create or replace function create_stock_transfer(
  p_tenant_id uuid,
  p_from_location_id uuid,
  p_to_location_id uuid,
  p_lines jsonb,
  p_notes text default null
) returns uuid as $$
declare
  v_transfer_id uuid;
  v_elem jsonb;
  v_item_id uuid;
  v_qty numeric;
  v_available numeric;
begin
  if p_from_location_id = p_to_location_id then
    raise exception 'Cannot transfer a location to itself';
  end if;

  insert into stock_transfers (tenant_id, from_location_id, to_location_id, status, notes)
  values (p_tenant_id, p_from_location_id, p_to_location_id, 'pending', p_notes)
  returning id into v_transfer_id;

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_item_id := (v_elem->>'item_id')::uuid;
    v_qty := (v_elem->>'qty')::numeric;

    if v_qty <= 0 then
      continue;
    end if;

    select coalesce(qty, 0) into v_available
    from item_stock_levels
    where tenant_id = p_tenant_id
      and location_id = p_from_location_id
      and item_id = v_item_id;

    if v_qty > v_available then
      raise exception 'Insufficient stock at origin location for item %: requested %, available %',
        v_item_id, v_qty, v_available;
    end if;

    insert into stock_transfer_items (stock_transfer_id, item_id, qty)
    values (v_transfer_id, v_item_id, v_qty);
  end loop;

  -- Reject a transfer with no valid lines.
  if not exists (select 1 from stock_transfer_items where stock_transfer_id = v_transfer_id) then
    raise exception 'No valid transfer lines provided';
  end if;

  return v_transfer_id;
end;
$$ language plpgsql security definer;

-- 5. Complete a pending transfer: re-validate origin stock, then move qty in stock_ledger.
create or replace function complete_stock_transfer(p_transfer_id uuid) returns void as $$
declare
  v_transfer record;
  v_line record;
  v_available numeric;
begin
  select * into v_transfer
  from stock_transfers
  where id = p_transfer_id and status = 'pending';

  if v_transfer is null then
    raise exception 'Stock transfer % is not pending', p_transfer_id;
  end if;

  for v_line in
    select * from stock_transfer_items where stock_transfer_id = p_transfer_id
  loop
    select coalesce(qty, 0) into v_available
    from item_stock_levels
    where tenant_id = v_transfer.tenant_id
      and location_id = v_transfer.from_location_id
      and item_id = v_line.item_id;

    if v_line.qty > v_available then
      raise exception 'Insufficient stock at origin location for item %: transfer %, available %',
        v_line.item_id, v_line.qty, v_available;
    end if;

    insert into stock_ledger (tenant_id, location_id, item_id, delta_qty, reason_type, reference_id)
    values (v_transfer.tenant_id, v_transfer.from_location_id, v_line.item_id, -v_line.qty, 'transfer', p_transfer_id);

    insert into stock_ledger (tenant_id, location_id, item_id, delta_qty, reason_type, reference_id)
    values (v_transfer.tenant_id, v_transfer.to_location_id, v_line.item_id, v_line.qty, 'transfer', p_transfer_id);
  end loop;

  update stock_transfers
  set status = 'completed'
  where id = p_transfer_id;
end;
$$ language plpgsql security definer;

-- 6. Cancel a pending transfer (no stock movement).
create or replace function cancel_stock_transfer(p_transfer_id uuid) returns void as $$
declare
  v_id uuid;
begin
  update stock_transfers
  set status = 'cancelled'
  where id = p_transfer_id and status = 'pending'
  returning id into v_id;

  if v_id is null then
    raise exception 'Stock transfer % can only be cancelled while pending', p_transfer_id;
  end if;
end;
$$ language plpgsql security definer;

-- 7. Grants for the anon client.
grant execute on function create_stock_transfer(uuid, uuid, uuid, jsonb, text) to anon;
grant execute on function complete_stock_transfer(uuid) to anon;
grant execute on function cancel_stock_transfer(uuid) to anon;

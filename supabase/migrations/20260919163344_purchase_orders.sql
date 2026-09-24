-- Supplier management and purchase-order receiving workflow.

-- 1. Suppliers.
create table suppliers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  contact_name text,
  phone text,
  email text,
  notes text,
  created_at timestamptz not null default now()
);

alter table suppliers enable row level security;

create policy "tenant isolation" on suppliers
  for all using (tenant_id = auth_tenant_id());

create policy "TEMP_DEMO_public_read_write" on suppliers
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

-- 2. Purchase orders.
create table purchase_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  location_id uuid not null references locations(id),
  supplier_id uuid not null references suppliers(id),
  status text not null default 'draft' check (status in ('draft','ordered','partially_received','received','cancelled')),
  notes text,
  created_at timestamptz not null default now()
);

alter table purchase_orders enable row level security;

create policy "tenant isolation" on purchase_orders
  for all using (tenant_id = auth_tenant_id());

create policy "TEMP_DEMO_public_read_write" on purchase_orders
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

-- 3. Purchase order line items.
create table purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references purchase_orders(id) on delete cascade,
  item_id uuid not null references items(id),
  qty_ordered numeric(12,3) not null check (qty_ordered > 0),
  qty_received numeric(12,3) not null default 0 check (qty_received >= 0),
  unit_cost numeric(12,2) not null
);

alter table purchase_order_items enable row level security;

create policy "tenant isolation via purchase order" on purchase_order_items
  for all using (
    exists (
      select 1 from purchase_orders
      where purchase_orders.id = purchase_order_items.purchase_order_id
        and purchase_orders.tenant_id = auth_tenant_id()
    )
  );

create policy "TEMP_DEMO_public_read_write" on purchase_order_items
  for all to anon
  using (
    exists (
      select 1 from purchase_orders
      where purchase_orders.id = purchase_order_items.purchase_order_id
        and purchase_orders.tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
    )
  )
  with check (
    exists (
      select 1 from purchase_orders
      where purchase_orders.id = purchase_order_items.purchase_order_id
        and purchase_orders.tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
    )
  );

-- 4. Create a draft purchase order.
-- p_lines: [{item_id, qty_ordered, unit_cost}]
create or replace function create_purchase_order(
  p_tenant_id uuid,
  p_location_id uuid,
  p_supplier_id uuid,
  p_lines jsonb,
  p_notes text default null
) returns uuid as $$
declare
  v_po_id uuid;
  v_elem jsonb;
begin
  insert into purchase_orders (tenant_id, location_id, supplier_id, status, notes)
  values (p_tenant_id, p_location_id, p_supplier_id, 'draft', p_notes)
  returning id into v_po_id;

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    insert into purchase_order_items (purchase_order_id, item_id, qty_ordered, unit_cost)
    values (
      v_po_id,
      (v_elem->>'item_id')::uuid,
      (v_elem->>'qty_ordered')::numeric,
      (v_elem->>'unit_cost')::numeric
    );
  end loop;

  return v_po_id;
end;
$$ language plpgsql security definer;

-- 5. Transition a draft PO to ordered.
create or replace function mark_purchase_order_ordered(p_po_id uuid) returns void as $$
declare
  v_id uuid;
begin
  update purchase_orders
  set status = 'ordered'
  where id = p_po_id and status = 'draft'
  returning id into v_id;

  if v_id is null then
    raise exception 'Purchase order % is not in draft status', p_po_id;
  end if;
end;
$$ language plpgsql security definer;

-- 6. Receive items against a PO.
-- p_receipts: [{purchase_order_item_id, qty_received_now}]
create or replace function receive_purchase_order_items(
  p_po_id uuid,
  p_receipts jsonb
) returns void as $$
declare
  v_po record;
  v_elem jsonb;
  v_line_id uuid;
  v_qty_now numeric;
  v_line record;
  v_all_received boolean := true;
  v_any_receipt boolean := false;
begin
  select * into v_po
  from purchase_orders
  where id = p_po_id and status in ('draft', 'ordered', 'partially_received');

  if v_po is null then
    raise exception 'Purchase order % cannot be received', p_po_id;
  end if;

  for v_elem in select * from jsonb_array_elements(p_receipts) loop
    v_line_id := (v_elem->>'purchase_order_item_id')::uuid;
    v_qty_now := (v_elem->>'qty_received_now')::numeric;

    if v_qty_now <= 0 then
      continue;
    end if;

    select * into v_line
    from purchase_order_items
    where id = v_line_id and purchase_order_id = p_po_id;

    if v_line is null then
      raise exception 'Line % does not belong to purchase order %', v_line_id, p_po_id;
    end if;

    if v_line.qty_received + v_qty_now > v_line.qty_ordered then
      raise exception 'Receiving % would exceed ordered quantity % for line %',
        v_qty_now, v_line.qty_ordered, v_line_id;
    end if;

    update purchase_order_items
    set qty_received = qty_received + v_qty_now
    where id = v_line_id;

    insert into stock_ledger (tenant_id, location_id, item_id, delta_qty, reason_type, reference_id)
    values (v_po.tenant_id, v_po.location_id, v_line.item_id, v_qty_now, 'purchase', p_po_id);

    v_any_receipt := true;
  end loop;

  if not v_any_receipt then
    raise exception 'No quantities provided to receive';
  end if;

  -- Recompute overall PO status.
  select not exists (
    select 1
    from purchase_order_items
    where purchase_order_id = p_po_id
      and qty_received < qty_ordered
  ) into v_all_received;

  update purchase_orders
  set status = case when v_all_received then 'received' else 'partially_received' end
  where id = p_po_id;
end;
$$ language plpgsql security definer;

-- 7. Cancel a PO that hasn't been received yet.
create or replace function cancel_purchase_order(p_po_id uuid) returns void as $$
declare
  v_id uuid;
begin
  update purchase_orders
  set status = 'cancelled'
  where id = p_po_id and status in ('draft', 'ordered')
  returning id into v_id;

  if v_id is null then
    raise exception 'Purchase order % can only be cancelled when draft or ordered (no receipts yet)', p_po_id;
  end if;
end;
$$ language plpgsql security definer;

-- 8. Grants for the anon client.
grant execute on function create_purchase_order(uuid, uuid, uuid, jsonb, text) to anon;
grant execute on function mark_purchase_order_ordered(uuid) to anon;
grant execute on function receive_purchase_order_items(uuid, jsonb) to anon;
grant execute on function cancel_purchase_order(uuid) to anon;

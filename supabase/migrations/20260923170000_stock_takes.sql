-- Stock takes (cycle counts): snapshot system stock, record physical counts, write
-- reconciling ledger entries for discrepancies.

-- 1. Stock take header.
create table stock_takes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  location_id uuid not null references locations(id),
  status text not null default 'draft' check (status in ('draft','completed','cancelled')),
  notes text,
  created_at timestamptz not null default now()
);

alter table stock_takes enable row level security;

create policy "tenant isolation" on stock_takes
  for all using (tenant_id = auth_tenant_id());

create policy "TEMP_DEMO_public_read_write" on stock_takes
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

-- 2. Stock take line items.
create table stock_take_lines (
  id uuid primary key default gen_random_uuid(),
  stock_take_id uuid not null references stock_takes(id) on delete cascade,
  item_id uuid not null references items(id),
  variant_id uuid references item_variants(id),
  system_qty numeric(12,3) not null,
  counted_qty numeric(12,3),
  notes text
);

alter table stock_take_lines enable row level security;

create policy "tenant isolation via stock take" on stock_take_lines
  for all using (
    exists (
      select 1 from stock_takes
      where stock_takes.id = stock_take_lines.stock_take_id
        and stock_takes.tenant_id = auth_tenant_id()
    )
  );

create policy "TEMP_DEMO_public_read_write" on stock_take_lines
  for all to anon
  using (
    exists (
      select 1 from stock_takes
      where stock_takes.id = stock_take_lines.stock_take_id
        and stock_takes.tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
    )
  )
  with check (
    exists (
      select 1 from stock_takes
      where stock_takes.id = stock_take_lines.stock_take_id
        and stock_takes.tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
    )
  );

-- 3. Create a draft stock take, snapshotting current system stock per line.
-- p_items: [{item_id, variant_id?}]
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

-- 4. Submit or update counted quantities without finalizing.
-- p_counts: [{stock_take_line_id, counted_qty}]
create or replace function submit_stock_take_count(
  p_stock_take_id uuid,
  p_counts jsonb
) returns void as $$
declare
  v_take record;
  v_elem jsonb;
  v_line_id uuid;
  v_counted numeric;
begin
  select * into v_take from stock_takes where id = p_stock_take_id and status = 'draft';
  if v_take is null then
    raise exception 'Stock take % is not in draft status', p_stock_take_id;
  end if;

  for v_elem in select * from jsonb_array_elements(p_counts) loop
    v_line_id := (v_elem->>'stock_take_line_id')::uuid;
    v_counted := (v_elem->>'counted_qty')::numeric;

    update stock_take_lines
    set counted_qty = v_counted
    where id = v_line_id
      and stock_take_id = p_stock_take_id;
  end loop;
end;
$$ language plpgsql security definer;

-- 5. Finalize a stock take: reject if any line uncounted, write adjustments for discrepancies.
create or replace function finalize_stock_take(p_stock_take_id uuid) returns void as $$
declare
  v_take record;
  v_line record;
  v_delta numeric;
begin
  select * into v_take from stock_takes where id = p_stock_take_id and status = 'draft';
  if v_take is null then
    raise exception 'Stock take % is not in draft status', p_stock_take_id;
  end if;

  if exists (
    select 1 from stock_take_lines
    where stock_take_id = p_stock_take_id and counted_qty is null
  ) then
    raise exception 'Stock take % has uncounted lines', p_stock_take_id;
  end if;

  for v_line in
    select * from stock_take_lines where stock_take_id = p_stock_take_id
  loop
    v_delta := v_line.counted_qty - v_line.system_qty;
    if v_delta <> 0 then
      insert into stock_ledger (tenant_id, location_id, item_id, variant_id, delta_qty, reason_type, reference_id)
      values (
        v_take.tenant_id,
        v_take.location_id,
        v_line.item_id,
        v_line.variant_id,
        v_delta,
        'adjustment',
        p_stock_take_id
      );
    end if;
  end loop;

  update stock_takes set status = 'completed' where id = p_stock_take_id;
end;
$$ language plpgsql security definer;

-- 6. Cancel a draft stock take.
create or replace function cancel_stock_take(p_stock_take_id uuid) returns void as $$
declare
  v_id uuid;
begin
  update stock_takes
  set status = 'cancelled'
  where id = p_stock_take_id and status = 'draft'
  returning id into v_id;

  if v_id is null then
    raise exception 'Stock take % can only be cancelled while draft', p_stock_take_id;
  end if;
end;
$$ language plpgsql security definer;

-- 7. Grants.
grant execute on function create_stock_take(uuid, uuid, jsonb, text) to anon;
grant execute on function submit_stock_take_count(uuid, jsonb) to anon;
grant execute on function finalize_stock_take(uuid) to anon;
grant execute on function cancel_stock_take(uuid) to anon;

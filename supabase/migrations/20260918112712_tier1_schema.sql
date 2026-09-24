-- Tier 1 schema additions: split payments, discounts, per-category tax rates.
-- Additive only — no change to the existing checkout flow; new structures are unused until Prompt 2+.

-- 1. Split payments per order
create table payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  order_id uuid not null references orders(id) on delete cascade,
  method text not null check (method in ('cash','card','other')),
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

alter table payments enable row level security;

create policy "tenant isolation" on payments
  for all using (tenant_id = auth_tenant_id());

-- TEMPORARY — DEMO ONLY. Matches the pattern in 20250916113500_temp_demo_access.sql.
create policy "TEMP_DEMO_public_read_write" on payments
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

-- 2 + 3. Discounts.
-- order-level discount column already exists on orders (verified in 20250916113300_initial_schema.sql);
-- this adds a per-line discount on order_items and an order-level discount reason string.
alter table order_items add column discount_amount numeric(12,2) not null default 0;
alter table orders add column discount_reason text;

-- 4. Per-category tax rates (null category_id = tenant default/fallback rate)
create table tax_rates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  category_id uuid references categories(id),
  rate numeric(5,4) not null check (rate >= 0 and rate < 1),
  created_at timestamptz not null default now()
);

alter table tax_rates enable row level security;

create policy "tenant isolation" on tax_rates
  for all using (tenant_id = auth_tenant_id());

-- TEMPORARY — DEMO ONLY. Matches the pattern in 20250916113500_temp_demo_access.sql.
create policy "TEMP_DEMO_public_read_write" on tax_rates
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

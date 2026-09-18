-- Tenancy
create table tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  vertical_type text not null default 'retail',
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table locations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  address text,
  timezone text not null default 'Asia/Karachi',
  created_at timestamptz not null default now()
);

-- Link Supabase auth users to a tenant + role
create table user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  location_id uuid references locations(id),
  role text not null default 'cashier' check (role in ('owner','manager','cashier','kitchen','stylist')),
  full_name text,
  created_at timestamptz not null default now()
);

-- Catalog
create table categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  parent_id uuid references categories(id),
  name text not null
);

create table items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  category_id uuid references categories(id),
  sku text,
  barcode text,
  name text not null,
  unit_type text not null default 'each' check (unit_type in ('each','weight','time')),
  cost_price numeric(12,2) not null default 0,
  price numeric(12,2) not null default 0,
  tax_class text,
  track_stock boolean not null default true,
  attributes jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Inventory ledger (append-only)
create table stock_ledger (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  location_id uuid not null references locations(id),
  item_id uuid not null references items(id),
  delta_qty numeric(12,3) not null,
  reason_type text not null check (reason_type in ('sale','purchase','adjustment','transfer','return','waste')),
  reference_id uuid,
  created_at timestamptz not null default now()
);

-- Orders
create table orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  location_id uuid not null references locations(id),
  staff_id uuid references user_profiles(id),
  order_type text not null default 'sale' check (order_type in ('sale','table_order','appointment','delivery')),
  status text not null default 'open' check (status in ('open','completed','voided')),
  subtotal numeric(12,2) not null default 0,
  tax numeric(12,2) not null default 0,
  discount numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  attributes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  item_id uuid not null references items(id),
  qty numeric(12,3) not null,
  unit_price numeric(12,2) not null,
  modifiers jsonb not null default '{}'::jsonb,
  notes text
);

-- Enable RLS on every tenant-scoped table
alter table tenants enable row level security;
alter table locations enable row level security;
alter table user_profiles enable row level security;
alter table categories enable row level security;
alter table items enable row level security;
alter table stock_ledger enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;

-- Helper: resolve the current user's tenant_id
create or replace function auth_tenant_id() returns uuid as $$
  select tenant_id from user_profiles where id = auth.uid()
$$ language sql stable security definer;

-- RLS policies: a user can only read/write rows belonging to their own tenant
create policy "tenant isolation" on tenants
  for all using (id = auth_tenant_id());

create policy "tenant isolation" on locations
  for all using (tenant_id = auth_tenant_id());

create policy "own profile or same tenant read" on user_profiles
  for select using (tenant_id = auth_tenant_id());
create policy "own profile update" on user_profiles
  for update using (id = auth.uid());

create policy "tenant isolation" on categories
  for all using (tenant_id = auth_tenant_id());

create policy "tenant isolation" on items
  for all using (tenant_id = auth_tenant_id());

create policy "tenant isolation" on stock_ledger
  for all using (tenant_id = auth_tenant_id());

create policy "tenant isolation" on orders
  for all using (tenant_id = auth_tenant_id());

create policy "tenant isolation via order" on order_items
  for all using (
    exists (select 1 from orders where orders.id = order_items.order_id and orders.tenant_id = auth_tenant_id())
  );

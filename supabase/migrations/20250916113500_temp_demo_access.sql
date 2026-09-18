-- TEMPORARY — DEMO ONLY.
-- This policy allows unauthenticated access to ONE hardcoded demo tenant for local development
-- and client demos before auth is wired back in.
-- This file must be reverted (policies dropped) before any real multi-tenant client is onboarded.
-- See supabase/migrations/20250916113500_temp_demo_access.sql.

create policy "TEMP_DEMO_public_read_write" on tenants
  for all to anon
  using (id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

create policy "TEMP_DEMO_public_read_write" on locations
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

create policy "TEMP_DEMO_public_read_write" on categories
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

create policy "TEMP_DEMO_public_read_write" on items
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

create policy "TEMP_DEMO_public_read_write" on stock_ledger
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

create policy "TEMP_DEMO_public_read_write" on orders
  for all to anon
  using (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593')
  with check (tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593');

create policy "TEMP_DEMO_public_read_write" on order_items
  for all to anon
  using (
    exists (
      select 1 from orders
      where orders.id = order_items.order_id
        and orders.tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
    )
  )
  with check (
    exists (
      select 1 from orders
      where orders.id = order_items.order_id
        and orders.tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
    )
  );

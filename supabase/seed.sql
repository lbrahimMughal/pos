-- Demo tenant + seed data for auth-stripped POS demos.
-- Apply after the temp demo access migration so unauthenticated queries can read/write this tenant.

insert into tenants (id, name, slug, vertical_type)
values ('5c14b48a-1db6-4953-8f1a-d8e1835ef593', 'Demo Store', 'demo-store', 'retail');

insert into locations (tenant_id, name)
values
  ('5c14b48a-1db6-4953-8f1a-d8e1835ef593', 'Main Location'),
  ('5c14b48a-1db6-4953-8f1a-d8e1835ef593', 'Downtown Branch');

insert into categories (tenant_id, name) values
  ('5c14b48a-1db6-4953-8f1a-d8e1835ef593', 'Beverages'),
  ('5c14b48a-1db6-4953-8f1a-d8e1835ef593', 'Snacks'),
  ('5c14b48a-1db6-4953-8f1a-d8e1835ef593', 'Household');

insert into items (tenant_id, category_id, name, price, barcode, unit_type, track_stock)
select
  '5c14b48a-1db6-4953-8f1a-d8e1835ef593',
  (select id from categories where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593' and name = 'Beverages'),
  item.name,
  item.price,
  item.barcode,
  'each',
  true
from (values
  ('Bottled Water 1L', 60.00, '100001'),
  ('Coca-Cola 500ml', 90.00, '100002'),
  ('Orange Juice 1L', 180.00, '100003'),
  ('Green Tea 500ml', 120.00, '100004')
) as item(name, price, barcode);

insert into items (tenant_id, category_id, name, price, barcode, unit_type, track_stock)
select
  '5c14b48a-1db6-4953-8f1a-d8e1835ef593',
  (select id from categories where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593' and name = 'Snacks'),
  item.name,
  item.price,
  item.barcode,
  'each',
  true
from (values
  ('Potato Chips', 70.00, '200001'),
  ('Chocolate Bar', 80.00, '200002'),
  ('Mixed Nuts 200g', 350.00, '200003'),
  ('Biscuits Pack', 50.00, '200004')
) as item(name, price, barcode);

insert into items (tenant_id, category_id, name, price, barcode, unit_type, track_stock)
select
  '5c14b48a-1db6-4953-8f1a-d8e1835ef593',
  (select id from categories where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593' and name = 'Household'),
  item.name,
  item.price,
  item.barcode,
  'each',
  true
from (values
  ('Dish Soap', 140.00, '300001'),
  ('Paper Towels', 220.00, '300002'),
  ('Laundry Detergent 1kg', 450.00, '300003'),
  ('Toothpaste', 160.00, '300004')
) as item(name, price, barcode);

insert into stock_ledger (tenant_id, location_id, item_id, delta_qty, reason_type)
select
  '5c14b48a-1db6-4953-8f1a-d8e1835ef593',
  (select id from locations where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593' and name = 'Main Location'),
  id,
  50,
  'adjustment'
from items
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593';

-- Demo tenant branding defaults.
update tenants
set settings = jsonb_build_object(
  'display_name', 'Demo Store',
  'primary_color', '#2563eb',
  'logo_url', null
)
where id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593';

-- Tier 1 seed: default fallback tax rate (null category_id) of 0 for the demo tenant,
-- matching the existing TAX_RATE = 0 constant. Additive; no behavior change.
insert into tax_rates (tenant_id, category_id, rate)
values ('5c14b48a-1db6-4953-8f1a-d8e1835ef593', null, 0);

begin;

-- 1. All stock takes are verification artifacts (17 rows on 2026-09-23).
create temp table doomed_stock_takes on commit drop as
select id from public.stock_takes where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593';

delete from public.stock_take_lines
where stock_take_id in (select id from doomed_stock_takes);

delete from public.stock_ledger
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
  and reference_id in (select id from doomed_stock_takes)
  and reason_type = 'adjustment';

delete from public.stock_takes
where id in (select id from doomed_stock_takes);

-- 2. Orders from verification runs on 2026-09-19 (refunds/voids/payments) and 2026-09-23 (stock-takes + held).
create temp table doomed_orders on commit drop as
select id from public.orders
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
  and created_at >= '2026-09-19 00:00:00+00';

create temp table doomed_refunds on commit drop as
select id from public.refunds
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
  and order_id in (select id from doomed_orders);

-- Refund children before refunds.
delete from public.refund_items
where refund_id in (select id from doomed_refunds);

delete from public.refunds
where id in (select id from doomed_refunds);

-- Order children before orders.
delete from public.stock_ledger
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
  and (reference_id in (select id from doomed_orders)
       or reference_id in (select id from doomed_refunds));

delete from public.payments
where order_id in (select id from doomed_orders);

delete from public.order_items
where order_id in (select id from doomed_orders);

delete from public.orders
where id in (select id from doomed_orders);

-- 3. Test supplier leftover.
delete from public.suppliers
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
  and name ilike '%test%';

commit;

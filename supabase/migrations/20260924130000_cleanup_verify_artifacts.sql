-- Data cleanup (one-off): remove verification-script artifacts from the demo tenant.
-- Everything deleted here was created 2026-09-24 by scripts/verify-gift-cards.mjs runs
-- plus one manual test order/customer (confirmed with owner). Seed demo data
-- (12 items, 2 locations, categories, pre-existing demo sales/refunds) is untouched.
begin;

create temp table doomed_orders on commit drop as
select id from public.orders
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
  and (
    customer_id in ('e5d775ce-f2e2-4a47-aaef-d224171229a3','f9be2794-bad2-49a0-aad3-2cefc4ec32e6')
    or created_at between '2026-09-24 07:48:00+00' and '2026-09-24 07:51:00+00'
  );

create temp table doomed_refunds on commit drop as
select id from public.refunds
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
  and order_id in (select id from doomed_orders);

-- Gift cards: feature shipped today; every existing row is a verify artifact.
delete from public.gift_card_ledger
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593';
delete from public.gift_cards
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593';

-- Loyalty rows belonging to the two test customers or to doomed orders.
delete from public.loyalty_ledger
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
  and (
    customer_id in ('e5d775ce-f2e2-4a47-aaef-d224171229a3','f9be2794-bad2-49a0-aad3-2cefc4ec32e6')
    or reference_id in (select id from doomed_orders)
  );

-- Refund children before refund parents.
delete from public.refund_items
where refund_id in (select id from doomed_refunds);
delete from public.refunds
where id in (select id from doomed_refunds);

-- Order children before orders (stock rows reference both orders and refunds).
delete from public.stock_ledger
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
  and (reference_id in (select id from doomed_orders) or reference_id in (select id from doomed_refunds));
delete from public.payments
where order_id in (select id from doomed_orders);
delete from public.order_items
where order_id in (select id from doomed_orders);
delete from public.orders
where id in (select id from doomed_orders);

-- Customers before the tier (customers.pricing_tier_id references it).
delete from public.customers
where tenant_id = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
  and id in ('e5d775ce-f2e2-4a47-aaef-d224171229a3','f9be2794-bad2-49a0-aad3-2cefc4ec32e6');
delete from public.pricing_tier_overrides
where pricing_tier_id = 'fef4491e-cfb8-475a-9375-0c569b7da497';
delete from public.pricing_tiers
where id = 'fef4491e-cfb8-475a-9375-0c569b7da497';

commit;

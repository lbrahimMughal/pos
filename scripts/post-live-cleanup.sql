begin;
create temp table doomed_orders on commit drop as
select id from public.orders where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and created_at >= '2026-09-27 00:00:00+00';

delete from public.refund_items where refund_id in (select id from public.refunds where order_id in (select id from doomed_orders));
delete from public.refunds where order_id in (select id from doomed_orders);
delete from public.order_items where order_id in (select id from doomed_orders);
delete from public.payments where order_id in (select id from doomed_orders);
delete from public.stock_ledger where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and reference_id in (select id from doomed_orders);
delete from public.orders where id in (select id from doomed_orders);

-- Also remove any live-verification customers/gift cards left today.
delete from public.loyalty_ledger where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and customer_id in (
  select id from public.customers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and name ilike 'Live Verify Customer'
);
delete from public.gift_card_ledger where gift_card_id in (
  select id from public.gift_cards where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and code='GC-SHEUK5CY'
);
delete from public.gift_cards where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and code='GC-SHEUK5CY';
delete from public.customers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and name ilike 'Live Verify Customer';

-- Remove live-verification stock adjustments on Bottled Water 1L today (no reference_id, +1).
delete from public.stock_ledger
where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593'
  and reason_type='adjustment'
  and reference_id is null
  and delta_qty = 1
  and item_id = (select id from public.items where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and name='Bottled Water 1L')
  and created_at >= '2026-09-27 00:00:00+00';
commit;

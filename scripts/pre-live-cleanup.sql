begin;
create temp table doomed_cust on commit drop as
select id from public.customers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and name ilike 'Live Verify Customer';
create temp table doomed_gc on commit drop as
select id from public.gift_cards where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and code in ('GC-6HR8S2FF');
create temp table doomed_orders on commit drop as
select id from public.orders where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593'
  and (discount_reason='LIVE VERIFICATION' or customer_id in (select id from doomed_cust));

delete from public.loyalty_ledger where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and customer_id in (select id from doomed_cust);
delete from public.gift_card_ledger where gift_card_id in (select id from doomed_gc);
delete from public.gift_cards where id in (select id from doomed_gc);
delete from public.refund_items where refund_id in (select id from public.refunds where order_id in (select id from doomed_orders));
delete from public.refunds where order_id in (select id from doomed_orders);
delete from public.order_items where order_id in (select id from doomed_orders);
delete from public.payments where order_id in (select id from doomed_orders);
delete from public.stock_ledger where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and reference_id in (select id from doomed_orders);
delete from public.orders where id in (select id from doomed_orders);
delete from public.customers where id in (select id from doomed_cust);
commit;

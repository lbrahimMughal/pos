with patterns as (
  select unnest(array['VERIFY','TEST','GC-VERIFY','VerifyTier','GC Verify Bot','verify','test'])::text as pat
)
select 'customers' as tbl, id::text as id, 'name' as fld, name as val from public.customers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and exists (select 1 from patterns where name ilike '%'||pat||'%')
union all
select 'customers', id::text, 'phone', phone from public.customers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and phone is not null and exists (select 1 from patterns where phone ilike '%'||pat||'%')
union all
select 'customers', id::text, 'email', email from public.customers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and email is not null and exists (select 1 from patterns where email ilike '%'||pat||'%')
union all
select 'customers', id::text, 'notes', notes from public.customers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and notes is not null and exists (select 1 from patterns where notes ilike '%'||pat||'%')
union all
select 'gift_cards', id::text, 'code', code from public.gift_cards where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and code is not null and exists (select 1 from patterns where code ilike '%'||pat||'%')
union all
select 'pricing_tiers', id::text, 'name', name from public.pricing_tiers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and exists (select 1 from patterns where name ilike '%'||pat||'%')
union all
select 'orders', id::text, 'discount_reason', discount_reason from public.orders where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and discount_reason is not null and exists (select 1 from patterns where discount_reason ilike '%'||pat||'%')
union all
select 'orders', id::text, 'attributes', attributes::text from public.orders where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and exists (select 1 from patterns where attributes::text ilike '%'||pat||'%')
union all
select 'order_items', id::text, 'notes', notes from public.order_items where exists (select 1 from orders o where o.id=order_items.order_id and o.tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593') and notes is not null and exists (select 1 from patterns where notes ilike '%'||pat||'%')
union all
select 'refunds', id::text, 'reason', reason from public.refunds where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and reason is not null and exists (select 1 from patterns where reason ilike '%'||pat||'%')
union all
select 'suppliers', id::text, 'name', name from public.suppliers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and exists (select 1 from patterns where name ilike '%'||pat||'%')
union all
select 'suppliers', id::text, 'notes', notes from public.suppliers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and notes is not null and exists (select 1 from patterns where notes ilike '%'||pat||'%')
union all
select 'purchase_orders', id::text, 'notes', notes from public.purchase_orders where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and notes is not null and exists (select 1 from patterns where notes ilike '%'||pat||'%')
union all
select 'stock_transfers', id::text, 'notes', notes from public.stock_transfers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and notes is not null and exists (select 1 from patterns where notes ilike '%'||pat||'%')
union all
select 'stock_takes', id::text, 'notes', notes from public.stock_takes where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and notes is not null and exists (select 1 from patterns where notes ilike '%'||pat||'%')
union all
select 'stock_take_lines', id::text, 'notes', notes from public.stock_take_lines where exists (select 1 from stock_takes st where st.id=stock_take_lines.stock_take_id and st.tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593') and notes is not null and exists (select 1 from patterns where notes ilike '%'||pat||'%')
order by tbl, id;

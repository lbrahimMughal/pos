select 'items' as tbl, count(*) as cnt from public.items where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' and is_active=true
union all select 'customers', count(*) from public.customers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593'
union all select 'gift_cards', count(*) from public.gift_cards where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593'
union all select 'pricing_tiers', count(*) from public.pricing_tiers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593'
union all select 'orders', count(*) from public.orders where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593'
union all select 'refunds', count(*) from public.refunds where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593'
union all select 'suppliers', count(*) from public.suppliers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593'
union all select 'purchase_orders', count(*) from public.purchase_orders where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593'
union all select 'stock_transfers', count(*) from public.stock_transfers where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593'
union all select 'stock_takes', count(*) from public.stock_takes where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593';

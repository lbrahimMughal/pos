select id, created_at, status, total, discount_reason, customer_id, attributes::text as attrs from public.orders where tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593' order by created_at desc;

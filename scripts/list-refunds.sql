select r.id, r.order_id, r.reason, r.total_refunded, r.created_at, o.total as order_total, o.created_at as order_created
from public.refunds r
join public.orders o on o.id=r.order_id
where r.tenant_id='5c14b48a-1db6-4953-8f1a-d8e1835ef593'
order by r.created_at desc;

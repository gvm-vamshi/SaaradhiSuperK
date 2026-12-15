-- ============ Mitra push tracking: handy queries ============

-- 1) Overall: sent vs opened (last 30 days)
select
  (select count(*)           from push_log where created_at > now() - interval '30 days') as notifications,
  (select coalesce(sum(sent),0) from push_log where created_at > now() - interval '30 days') as delivered_devices,
  (select count(*) from push_opens o join push_log l on l.id = o.log_id
     where l.created_at > now() - interval '30 days') as opens,
  round(100.0 *
    (select count(*) from push_opens o join push_log l on l.id = o.log_id
       where l.created_at > now() - interval '30 days')
    / nullif((select sum(sent) from push_log where created_at > now() - interval '30 days'),0), 1) as open_rate_pct;

-- 2) By type
select
  k.kind, k.notifications, k.delivered_devices, coalesce(o.opens,0) as opens,
  round(100.0 * coalesce(o.opens,0) / nullif(k.delivered_devices,0), 1) as open_rate_pct
from (select kind, count(*) as notifications, sum(sent) as delivered_devices
      from push_log where created_at > now() - interval '30 days' group by kind) k
left join (select l.kind, count(*) as opens
           from push_opens po join push_log l on l.id = po.log_id
           where l.created_at > now() - interval '30 days' group by l.kind) o on o.kind = k.kind
order by k.notifications desc;

-- 3) Each notification (latest first)
select
  l.created_at at time zone 'Asia/Kolkata' as sent_at_ist,
  l.kind, l.title, l.targeted, l.sent, l.failed,
  count(o.id) as opens,
  round(100.0 * count(o.id) / nullif(l.sent,0), 1) as open_rate_pct
from push_log l
left join push_opens o on o.log_id = l.id
group by l.id
order by l.created_at desc
limit 50;

-- 4) Stores that opened a specific notification (put the id from query 3)
-- select o.store_code, s.name, o.opened_at
-- from push_opens o left join stores s on s.code = o.store_code
-- where o.log_id = '<push_log id>' order by o.opened_at;

-- 5) Stores with the app installed but who never opened any notification
select t.store_code, s.name
from (select distinct store_code from sp_push_tokens where store_code is not null) t
left join stores s on s.code = t.store_code
where t.store_code not in (select store_code from push_opens where store_code is not null);

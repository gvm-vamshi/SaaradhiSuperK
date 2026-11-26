-- ============================================================
-- SuperK Mitra — Campaign Calling
-- Run in Supabase SQL Editor after 0001_init.sql.
-- Depends on: stores, profiles, auth_role(), auth_store()  (all from 0001_init.sql)
--
-- Scoping model (matches the existing v_store_stats pattern):
--   * RLS on the base tables scopes SP to their own store, admin/agent to all.
--   * The stat VIEWS are plain views granted to `authenticated` (NOT security_invoker),
--     exactly like v_store_stats — they expose aggregates, and the ASM / SAE pages
--     filter to their own stores in app code (ASM by stores.asm_owner = full_name,
--     SAE by their RLS-scoped tickets). No sae_store_assignments table is required.
-- ============================================================

-- 1) Campaigns (admin-created; usually one active at a time) -------------------
create table if not exists campaigns (
  id          bigint generated always as identity primary key,
  name        text not null,
  description text,                 -- offer details shown to the SP
  active      boolean not null default false,
  created_at  timestamptz default now(),
  created_by  uuid
);
alter table campaigns enable row level security;

drop policy if exists camp_read  on campaigns;
create policy camp_read on campaigns
  for select to authenticated using (true);

drop policy if exists camp_admin on campaigns;
create policy camp_admin on campaigns
  for all to authenticated
  using (auth_role() = 'admin') with check (auth_role() = 'admin');

-- 2) Contacts (one row per customer per store) --------------------------------
create table if not exists campaign_contacts (
  id             bigint generated always as identity primary key,
  campaign_id    bigint not null references campaigns(id) on delete cascade,
  store_code     text not null references stores(code),
  customer_name  text,
  customer_phone text not null,
  status         text not null default 'Pending',  -- Pending|Called|Connected|No answer|Interested|Not interested
  call_count     int  not null default 0,
  last_called_at timestamptz,
  created_at     timestamptz default now()
);
alter table campaign_contacts enable row level security;
create index if not exists cc_store_idx on campaign_contacts (campaign_id, store_code, id);

-- SP: read + update own store's contacts
drop policy if exists cc_sp_sel on campaign_contacts;
create policy cc_sp_sel on campaign_contacts
  for select to authenticated
  using (auth_role() = 'sp' and store_code = auth_store());

drop policy if exists cc_sp_upd on campaign_contacts;
create policy cc_sp_upd on campaign_contacts
  for update to authenticated
  using (auth_role() = 'sp' and store_code = auth_store())
  with check (auth_role() = 'sp' and store_code = auth_store());

-- Admin / agent: full access (CSV upload, corrections)
drop policy if exists cc_admin on campaign_contacts;
create policy cc_admin on campaign_contacts
  for all to authenticated
  using (auth_role() in ('admin','agent')) with check (auth_role() in ('admin','agent'));

-- 3) Call logs (one row per tap = call attempted) -----------------------------
create table if not exists campaign_call_logs (
  id          bigint generated always as identity primary key,
  contact_id  bigint not null references campaign_contacts(id) on delete cascade,
  campaign_id bigint not null,
  store_code  text not null,
  sp_id       uuid,
  phone       text,
  clicked_at  timestamptz default now()
);
alter table campaign_call_logs enable row level security;
create index if not exists ccl_idx on campaign_call_logs (campaign_id, store_code, clicked_at);

drop policy if exists ccl_sp_ins on campaign_call_logs;
create policy ccl_sp_ins on campaign_call_logs
  for insert to authenticated
  with check (auth_role() = 'sp' and store_code = auth_store());

drop policy if exists ccl_read on campaign_call_logs;
create policy ccl_read on campaign_call_logs
  for select to authenticated
  using (
    (auth_role() = 'sp' and store_code = auth_store())
    or auth_role() in ('admin','agent')
  );

-- 4) Per-store unlock progress (reveal 20 at a time) --------------------------
create table if not exists campaign_store_progress (
  campaign_id bigint not null references campaigns(id) on delete cascade,
  store_code  text not null,
  unlocked    int  not null default 20,
  updated_at  timestamptz default now(),
  primary key (campaign_id, store_code)
);
alter table campaign_store_progress enable row level security;

drop policy if exists csp_sp on campaign_store_progress;
create policy csp_sp on campaign_store_progress
  for all to authenticated
  using (auth_role() = 'sp' and store_code = auth_store())
  with check (auth_role() = 'sp' and store_code = auth_store());

drop policy if exists csp_admin on campaign_store_progress;
create policy csp_admin on campaign_store_progress
  for select to authenticated
  using (auth_role() in ('admin','agent'));

-- 5) Stat views — plain views granted to authenticated (same as v_store_stats).
--    They run with the view owner's rights, so they aggregate ALL stores;
--    the ASM / SAE pages filter to their own stores in app code.
create or replace view campaign_store_stats as
select
  c.campaign_id,
  c.store_code,
  s.name      as store_name,
  s.asm_owner as asm_owner,
  count(*)                                             as assigned,
  count(*) filter (where c.call_count > 0)             as called,
  count(*) filter (where c.status = 'Connected')       as connected,
  count(*) filter (where c.status = 'Interested')      as interested,
  count(*) filter (where c.status = 'No answer')       as no_answer,
  count(*) filter (where c.status = 'Not interested')  as not_interested,
  coalesce(sum(c.call_count), 0)                       as total_attempts,
  max(c.last_called_at)                                as last_activity
from campaign_contacts c
left join stores s on s.code = c.store_code
group by c.campaign_id, c.store_code, s.name, s.asm_owner;

grant select on campaign_store_stats to authenticated;

create or replace view campaign_overall_stats as
select
  campaign_id,
  count(distinct store_code)                      as stores,
  count(*)                                        as assigned,
  count(*) filter (where call_count > 0)          as called,
  count(*) filter (where status = 'Connected')    as connected,
  count(*) filter (where status = 'Interested')   as interested,
  coalesce(sum(call_count), 0)                    as total_attempts
from campaign_contacts
group by campaign_id;

grant select on campaign_overall_stats to authenticated;

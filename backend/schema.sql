-- ShippityShop PNW reseller hub: opt-in alerts schema (Supabase / Postgres)
-- Applied to Supabase project pnw-reseller-hub (mfrusxzrwjjsiigxwxuq) on Dec 29, 2026.
-- Safe to re-run: uses IF NOT EXISTS / OR REPLACE where possible.

create extension if not exists pgcrypto;

-- ---------- subscribers ----------
create table if not exists public.subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  email_normalized text generated always as (lower(trim(email))) stored,
  status text not null default 'pending' check (status in ('pending','confirmed','unsubscribed')),
  auth_user_id uuid unique references auth.users(id) on delete set null,  -- linked on first magic-link sign-in
  confirm_token_hash text,          -- sha256 of the double opt-in token; raw token only in the email
  confirm_sent_at timestamptz,
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  unsubscribe_token_hash text not null,  -- sha256 of the one-click unsubscribe token
  consent_text text,                -- the wording the user agreed to
  consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists subscribers_email_uq on public.subscribers (email_normalized);

-- ---------- preferences (one row per subscriber) ----------
create table if not exists public.preferences (
  subscriber_id uuid primary key references public.subscribers(id) on delete cascade,
  zip text check (zip is null or zip ~ '^\d{5}$'),   -- ZIP only; a typed street address is geocoded then discarded
  lat double precision,
  lng double precision,
  radius_miles integer check (radius_miles is null or radius_miles in (10,25,50,100,250)), -- null = anywhere
  states text[] not null default '{WA,OR,ID}',
  alert_premium_changes boolean not null default true,
  alert_new_houses boolean not null default true,
  alert_weekly_digest boolean not null default false,
  alert_new_content boolean not null default false,
  frequency text not null default 'weekly' check (frequency in ('instant','weekly','monthly')),
  updated_at timestamptz not null default now(),
  constraint states_valid check (states <@ array['WA','OR','ID']::text[])
);

-- ---------- auction houses (mirror of data/auction-houses.json, loaded by backend/sync_houses.py) ----------
create table if not exists public.auction_houses (
  id text primary key,              -- slug, e.g. just-average-goods
  name text not null,
  city text not null,
  state text not null check (state in ('WA','OR','ID')),
  lat double precision,
  lng double precision,
  location_precision text check (location_precision in ('address','city')),
  premium text,
  website text,
  active boolean not null default true,
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- followed houses ----------
create table if not exists public.followed_houses (
  subscriber_id uuid not null references public.subscribers(id) on delete cascade,
  house_id text not null references public.auction_houses(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (subscriber_id, house_id)
);

-- ---------- change log (only verified changes are alerted) ----------
create table if not exists public.change_log (
  id bigserial primary key,
  house_id text references public.auction_houses(id) on delete set null,  -- null for site-wide items (new tools/guides)
  change_type text not null check (change_type in ('premium_change','new_house','upcoming_auction','new_content')),
  field text,                       -- e.g. premium, schedule, pickup
  old_value text,
  new_value text,
  title text,                       -- for upcoming auctions / new content
  event_date date,                  -- auction date for upcoming_auction
  url text,
  verified_at timestamptz,          -- null = not yet verified, never alerted
  source_url text,
  created_at timestamptz not null default now()
);
create index if not exists change_log_verified_idx on public.change_log (verified_at);

-- ---------- sends (idempotency + audit) ----------
create table if not exists public.sends (
  id bigserial primary key,
  subscriber_id uuid not null references public.subscribers(id) on delete cascade,
  kind text not null check (kind in ('confirm','manage_link','alert','digest')),
  dedupe_key text not null,         -- e.g. 'alert:2026-W02' or 'change:123'
  change_ids bigint[] not null default '{}',
  provider_message_id text,
  status text not null default 'queued' check (status in ('queued','sent','failed','skipped')),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create unique index if not exists sends_dedupe_uq on public.sends (subscriber_id, kind, dedupe_key);

-- ---------- ZIP centroids (optional cache; loaded from a public US ZIP centroid file) ----------
create table if not exists public.zip_centroids (
  zip text primary key check (zip ~ '^\d{5}$'),
  lat double precision not null,
  lng double precision not null
);

-- ---------- Row-level security ----------
alter table public.subscribers enable row level security;
alter table public.preferences enable row level security;
alter table public.followed_houses enable row level security;
alter table public.change_log enable row level security;
alter table public.sends enable row level security;
alter table public.auction_houses enable row level security;
alter table public.zip_centroids enable row level security;

-- No anon policies at all: sign-ups go through the 'subscribe' edge function (service role),
-- confirmation/unsubscribe go through edge functions. Anonymous visitors cannot read or write anything.

-- Signed-in users (magic link) can see and edit only their own rows.
create or replace function public.current_subscriber_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.subscribers where auth_user_id = auth.uid()
$$;

drop policy if exists subscribers_self_select on public.subscribers;
create policy subscribers_self_select on public.subscribers for select to authenticated
  using (auth_user_id = auth.uid());

drop policy if exists preferences_self_select on public.preferences;
create policy preferences_self_select on public.preferences for select to authenticated
  using (subscriber_id = public.current_subscriber_id());
drop policy if exists preferences_self_update on public.preferences;
create policy preferences_self_update on public.preferences for update to authenticated
  using (subscriber_id = public.current_subscriber_id())
  with check (subscriber_id = public.current_subscriber_id());

drop policy if exists followed_self_all on public.followed_houses;
create policy followed_self_all on public.followed_houses for all to authenticated
  using (subscriber_id = public.current_subscriber_id())
  with check (subscriber_id = public.current_subscriber_id());

drop policy if exists houses_read on public.auction_houses;
create policy houses_read on public.auction_houses for select to authenticated using (true);

-- change_log, sends, zip_centroids: no client policies; service role only.

-- Delete everything for the signed-in user (called from alerts/manage/).
create or replace function public.delete_my_subscription() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.subscribers where auth_user_id = auth.uid();  -- cascades to preferences, follows, sends
end $$;
revoke all on function public.delete_my_subscription() from public;
grant execute on function public.delete_my_subscription() to authenticated;

-- Link a magic-link auth user to the subscriber row with the same verified email.
create or replace function public.link_subscriber_auth() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.subscribers set auth_user_id = new.id
   where email_normalized = lower(trim(new.email)) and auth_user_id is null;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.link_subscriber_auth();

-- Housekeeping: drop pending sign-ups never confirmed after 7 days.
-- (Schedule with pg_cron or run manually.)
create or replace function public.purge_unconfirmed() returns void
language sql security definer set search_path = public as $$
  delete from public.subscribers where status = 'pending' and created_at < now() - interval '7 days';
$$;

-- ---------- upcoming auctions (filled weekly by collect_upcoming.py) ----------
create table if not exists public.upcoming_auctions (
  id bigserial primary key,
  house_id text not null references public.auction_houses(id) on delete cascade,
  platform text,                    -- hibid, proxibid, cyberauctions, publicsurplus
  external_id text,                 -- platform auction id when available
  title text not null,
  start_date date,
  end_date date,                    -- closing / auction date
  preview text,
  pickup text,
  catalog_url text not null,
  premium_shown text,               -- buyer's premium as printed in that catalog (null if not shown)
  location text,
  summary_only boolean not null default false,  -- lot-level marketplaces (Public Surplus) get one summary row
  collected_at timestamptz not null default now(),
  unique (house_id, catalog_url, title)
);
create index if not exists upcoming_end_idx on public.upcoming_auctions (end_date);
alter table public.upcoming_auctions enable row level security;  -- service role only; no public policies

-- Review flag for change_log candidates (e.g. a catalog premium that differs from the directory).
alter table public.change_log add column if not exists review_status text
  check (review_status in ('needs review','approved','rejected'));

-- ---------- Security hardening (applied Dec 29, 2026 as migrations
-- security_hardening_function_grants and security_invoker_functions) ----------
-- SECURITY DEFINER functions: no PUBLIC/anon/authenticated EXECUTE unless needed.
revoke all on function public.current_subscriber_id() from public, anon, authenticated;
grant execute on function public.current_subscriber_id() to authenticated;  -- needed by RLS policies
revoke all on function public.delete_my_subscription() from public, anon, authenticated;
grant execute on function public.delete_my_subscription() to authenticated;  -- called from alerts/manage/
revoke all on function public.link_subscriber_auth() from public, anon, authenticated;  -- trigger only
revoke all on function public.purge_unconfirmed() from public, anon, authenticated;     -- service role / cron only

-- Least-privilege table grants. RLS already blocks rows, but TRUNCATE bypasses RLS.
revoke all on public.subscribers, public.preferences, public.followed_houses, public.auction_houses,
  public.change_log, public.sends, public.zip_centroids, public.upcoming_auctions from anon, authenticated;
grant select on public.subscribers to authenticated;
grant select, update on public.preferences to authenticated;
grant select, insert, update, delete on public.followed_houses to authenticated;
grant select on public.auction_houses to authenticated;

-- Run as the caller instead of SECURITY DEFINER.
alter function public.current_subscriber_id() security invoker;
grant delete on public.subscribers to authenticated;
drop policy if exists subscribers_self_delete on public.subscribers;
create policy subscribers_self_delete on public.subscribers for delete to authenticated
  using (auth_user_id = (select auth.uid()));
alter function public.delete_my_subscription() security invoker;

drop policy if exists subscribers_self_select on public.subscribers;
create policy subscribers_self_select on public.subscribers for select to authenticated
  using (auth_user_id = (select auth.uid()));

-- Only verified Auth emails are linked to subscribers.
create or replace function public.link_subscriber_auth() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email_confirmed_at is not null and new.email is not null then
    update public.subscribers set auth_user_id = new.id
     where email_normalized = lower(trim(new.email)) and auth_user_id is null;
  end if;
  return new;
end $$;
revoke all on function public.link_subscriber_auth() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.link_subscriber_auth();


-- 1. area_auctions: daily one-time / area-wide PNW auction sweep
create table if not exists public.area_auctions (
  id bigserial primary key,
  source text not null check (source in ('hibid_area','grafe','murphy')),
  external_id text,
  dedupe_key text not null unique,
  seller text not null,
  title text not null,
  auction_type text not null default 'other'
    check (auction_type in ('estate','liquidation','vehicles_equipment','restaurant','tools','other')),
  start_date date,
  end_date date,
  city text,
  state text not null check (state in ('WA','OR','ID')),
  zip text check (zip is null or zip ~ '^\d{5}$'),
  lat double precision,
  lng double precision,
  catalog_url text not null,
  description text,
  lot_count integer,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists area_auctions_state_end_idx on public.area_auctions (state, end_date);
create index if not exists area_auctions_first_seen_idx on public.area_auctions (first_seen_at desc);
alter table public.area_auctions enable row level security;
drop policy if exists area_auctions_public_read on public.area_auctions;
create policy area_auctions_public_read on public.area_auctions for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.area_auctions from anon, authenticated;
grant select on public.area_auctions to anon, authenticated;

-- 2. preferences: opt-in "One-time auctions near me" (off by default for existing users)
alter table public.preferences
  add column if not exists alert_onetime_nearby boolean not null default false,
  add column if not exists onetime_types text[] not null default '{}',
  add column if not exists onetime_keywords text[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'preferences_onetime_types_valid') then
    alter table public.preferences add constraint preferences_onetime_types_valid
      check (onetime_types <@ array['estate','liquidation','vehicles_equipment','restaurant','tools','other']::text[]);
  end if;
end $$;

-- 3. collector_health: per-platform run metrics (service-role only)
create table if not exists public.collector_health (
  id bigserial primary key,
  job_name text not null,
  platform text not null,
  run_at timestamptz not null default now(),
  houses_checked integer not null default 0,
  items_found integer not null default 0,
  ok_count integer not null default 0,
  robots_count integer not null default 0,
  http_error_count integer not null default 0,
  challenge_count integer not null default 0,
  notes text
);
create index if not exists collector_health_plat_run_idx on public.collector_health (platform, run_at desc);
alter table public.collector_health enable row level security;
revoke all on public.collector_health from public, anon, authenticated;

-- 4. collector_health_alerts(): flags zero-results, missed runs, and >70% sharp drops
create or replace function public.collector_health_alerts()
returns table (
  platform text,
  job_name text,
  alert_kind text,
  severity text,
  detail text,
  last_run_at timestamptz,
  latest_items integer,
  trailing_avg numeric
)
language sql
stable
security invoker
set search_path = public
as $$
with ranked as (
  select
    ch.platform,
    ch.job_name,
    ch.run_at,
    ch.items_found,
    ch.houses_checked,
    ch.robots_count,
    ch.http_error_count,
    ch.challenge_count,
    row_number() over (partition by ch.platform order by ch.run_at desc) as rn
  from public.collector_health ch
),
latest as (
  select * from ranked where rn = 1
),
trail4 as (
  select
    platform,
    round(avg(items_found)::numeric, 2) as avg4,
    count(*) as n4
  from ranked
  where rn between 2 and 5
  group by platform
),
expected(platform, job_name, max_age) as (
  values
    ('hibid_area',    'sweep-onetime',    interval '30 hours'),
    ('grafe',         'sweep-onetime',    interval '30 hours'),
    ('murphy',        'sweep-onetime',    interval '30 hours'),
    ('hibid',         'collect-upcoming', interval '8 days'),
    ('proxibid',      'collect-upcoming', interval '8 days'),
    ('cyberauctions', 'collect-upcoming', interval '8 days'),
    ('publicsurplus', 'collect-upcoming', interval '8 days')
)
-- A. Zero results when trailing 4-run average > 0
select
  l.platform,
  l.job_name,
  'zero_results'::text as alert_kind,
  'high'::text as severity,
  format('0 items found across %s checked (trailing 4-run avg: %s; http_err=%s, robots=%s, challenge=%s)',
         l.houses_checked, t.avg4, l.http_error_count, l.robots_count, l.challenge_count) as detail,
  l.run_at as last_run_at,
  l.items_found as latest_items,
  t.avg4 as trailing_avg
from latest l
join trail4 t on t.platform = l.platform
where l.items_found = 0 and t.avg4 > 0

union all

-- B. Missed scheduled run
select
  e.platform,
  e.job_name,
  'missed_run'::text as alert_kind,
  'high'::text as severity,
  case
    when l.run_at is null then format('No runs recorded yet for %s (%s)', e.platform, e.job_name)
    else format('Last run was %s ago (threshold: %s)', round(extract(epoch from (now() - l.run_at))/3600, 1) || 'h', e.max_age)
  end as detail,
  l.run_at as last_run_at,
  l.items_found as latest_items,
  t.avg4 as trailing_avg
from expected e
left join latest l on l.platform = e.platform
left join trail4 t on t.platform = e.platform
where l.run_at is null or (now() - l.run_at) > e.max_age

union all

-- C. Sharp drop (>70% below trailing 4-run average)
select
  l.platform,
  l.job_name,
  'sharp_drop'::text as alert_kind,
  'medium'::text as severity,
  format('Items dropped >70%%: %s vs trailing 4-run avg %s', l.items_found, t.avg4) as detail,
  l.run_at as last_run_at,
  l.items_found as latest_items,
  t.avg4 as trailing_avg
from latest l
join trail4 t on t.platform = l.platform
where l.items_found > 0 and t.avg4 >= 3 and l.items_found < (t.avg4 * 0.30);
$$;

revoke all on function public.collector_health_alerts() from public, anon, authenticated;
grant execute on function public.collector_health_alerts() to service_role;

-- One-time auctions: PNW-only locations and distinction from regular directory houses.
alter table public.area_auctions drop constraint if exists area_auctions_pnw_zip;
alter table public.area_auctions add constraint area_auctions_pnw_zip check (
  zip is null
  or (state = 'ID' and substring(zip from 1 for 3)::integer between 832 and 838)
  or (state = 'OR' and substring(zip from 1 for 3)::integer between 970 and 979)
  or (state = 'WA' and (substring(zip from 1 for 3)::integer between 980 and 986 or substring(zip from 1 for 3)::integer between 988 and 994))
);

alter table public.area_auctions add column if not exists is_regular_house boolean not null default false;
alter table public.preferences add column if not exists onetime_include_regular boolean not null default false;

create or replace function public.set_area_auction_regular_house() returns trigger
language plpgsql security invoker set search_path = public as $$
declare
  seller_norm text;
begin
  seller_norm := regexp_replace(lower(replace(coalesce(new.seller, ''), '&', ' and ')), '[^a-z0-9]', '', 'g');
  select exists (
    select 1
    from public.auction_houses h
    cross join lateral unnest(
      array_remove(array[
        h.name,
        regexp_replace(h.name, '\s*\([^)]*\)', '', 'g'),
        substring(h.name from '\(([^)]*)\)')
      ], null) || regexp_split_to_array(h.name, '\s+dba\s+', 'i')
    ) as alias(name)
    where seller_norm <> ''
      and regexp_replace(lower(replace(alias.name, '&', ' and ')), '[^a-z0-9]', '', 'g') = seller_norm
  ) into new.is_regular_house;
  return new;
end $$;
revoke all on function public.set_area_auction_regular_house() from public, anon, authenticated;

drop trigger if exists area_auctions_set_regular_house on public.area_auctions;
create trigger area_auctions_set_regular_house
before insert or update of seller, is_regular_house on public.area_auctions
for each row execute function public.set_area_auction_regular_house();

update public.area_auctions set seller = seller;

CREATE OR REPLACE FUNCTION public.collector_health_alerts()
 RETURNS TABLE(platform text, job_name text, alert_kind text, severity text, detail text, last_run_at timestamp with time zone, latest_items integer, trailing_avg numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
with ranked as (
  select
    ch.platform,
    ch.job_name,
    ch.run_at,
    ch.items_found,
    ch.houses_checked,
    ch.robots_count,
    ch.http_error_count,
    ch.challenge_count,
    row_number() over (partition by ch.platform order by ch.run_at desc) as rn
  from public.collector_health ch
),
latest as (
  select * from ranked where rn = 1
),
trail4 as (
  select
    platform,
    round(avg(items_found)::numeric, 2) as avg4,
    count(*) as n4
  from ranked
  where rn between 2 and 5
  group by platform
),
expected(platform, job_name, max_age, first_scheduled) as (
  values
    ('hibid_area',    'sweep-onetime',    interval '30 hours', timestamptz '2026-12-30 13:00:00+00'),
    ('grafe',         'sweep-onetime',    interval '30 hours', timestamptz '2026-12-30 13:00:00+00'),
    ('murphy',        'sweep-onetime',    interval '30 hours', timestamptz '2026-12-30 13:00:00+00'),
    ('hibid',         'collect-upcoming', interval '8 days', timestamptz '2027-01-03 14:00:00+00'),
    ('proxibid',      'collect-upcoming', interval '8 days', timestamptz '2027-01-03 14:05:00+00'),
    ('cyberauctions', 'collect-upcoming', interval '8 days', timestamptz '2027-01-03 14:05:00+00'),
    ('publicsurplus', 'collect-upcoming', interval '8 days', timestamptz '2027-01-03 14:05:00+00')
)
-- A. Zero results when trailing 4-run average > 0
select
  l.platform,
  l.job_name,
  'zero_results'::text as alert_kind,
  'high'::text as severity,
  format('0 items found across %s checked (trailing 4-run avg: %s; http_err=%s, robots=%s, challenge=%s)',
         l.houses_checked, t.avg4, l.http_error_count, l.robots_count, l.challenge_count) as detail,
  l.run_at as last_run_at,
  l.items_found as latest_items,
  t.avg4 as trailing_avg
from latest l
join trail4 t on t.platform = l.platform
where l.items_found = 0 and t.avg4 > 0

union all

-- B. Missed scheduled run
select
  e.platform,
  e.job_name,
  'missed_run'::text as alert_kind,
  'high'::text as severity,
  case
    when l.run_at is null then format('No runs recorded yet for %s (%s)', e.platform, e.job_name)
    else format('Last run was %s ago (threshold: %s)', round(extract(epoch from (now() - l.run_at))/3600, 1) || 'h', e.max_age)
  end as detail,
  l.run_at as last_run_at,
  l.items_found as latest_items,
  t.avg4 as trailing_avg
from expected e
left join latest l on l.platform = e.platform
left join trail4 t on t.platform = e.platform
where (l.run_at is null and now() >= e.first_scheduled) or (l.run_at is not null and (now() - l.run_at) > e.max_age)

union all

-- C. Sharp drop (>70% below trailing 4-run average)
select
  l.platform,
  l.job_name,
  'sharp_drop'::text as alert_kind,
  'medium'::text as severity,
  format('Items dropped >70%%: %s vs trailing 4-run avg %s', l.items_found, t.avg4) as detail,
  l.run_at as last_run_at,
  l.items_found as latest_items,
  t.avg4 as trailing_avg
from latest l
join trail4 t on t.platform = l.platform
where l.items_found > 0 and t.avg4 >= 3 and l.items_found < (t.avg4 * 0.30);
$function$;

revoke all on function public.collector_health_alerts() from public, anon, authenticated;
grant execute on function public.collector_health_alerts() to service_role;
-- ---------- Account-first sign-in & follow migration (Dec 29, 2026) ----------

create table if not exists public.signin_rate_limits (
  id bigserial primary key,
  bucket text not null,
  created_at timestamptz not null default now()
);
create index if not exists signin_rate_limits_bucket_created_idx
  on public.signin_rate_limits (bucket, created_at desc);
alter table public.signin_rate_limits enable row level security;

alter table public.preferences alter column alert_weekly_digest set default true;

create or replace function public.sync_preferences_zip_coords() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_lat double precision;
  v_lng double precision;
begin
  if new.zip is null or btrim(new.zip) = '' then
    new.zip := null;
    new.lat := null;
    new.lng := null;
  elsif tg_op = 'INSERT' or new.zip is distinct from old.zip or new.lat is null or new.lng is null then
    select z.lat, z.lng into v_lat, v_lng from public.zip_centroids z where z.zip = new.zip;
    if found then
      new.lat := v_lat;
      new.lng := v_lng;
    elsif tg_op = 'UPDATE' and new.zip is distinct from old.zip then
      new.lat := null;
      new.lng := null;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists preferences_sync_zip_coords on public.preferences;
create trigger preferences_sync_zip_coords
  before insert or update of zip on public.preferences
  for each row execute function public.sync_preferences_zip_coords();

create or replace function public.ensure_my_subscriber(
  p_consent_text text default null,
  p_reactivate boolean default false
) returns table (id uuid, email text, status text, is_new boolean)
language plpgsql security definer set search_path = public, auth as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_sub public.subscribers%rowtype;
  v_is_new boolean := false;
  v_consent text := coalesce(nullif(btrim(p_consent_text), ''), 'Signed in with email to receive ShippityShop auction house alerts.');
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select u.email, u.email_confirmed_at into v_email, v_confirmed
  from auth.users u where u.id = v_uid;

  if v_email is null or v_confirmed is null then
    raise exception 'Verified email required';
  end if;

  select * into v_sub from public.subscribers s where s.auth_user_id = v_uid;

  if not found then
    select * into v_sub from public.subscribers s
    where s.email_normalized = lower(trim(v_email)) and s.auth_user_id is null;
    if found then
      update public.subscribers s
      set auth_user_id = v_uid,
          status = case when s.status = 'pending' or p_reactivate then 'confirmed' else s.status end,
          confirmed_at = coalesce(s.confirmed_at, now()),
          unsubscribed_at = case when p_reactivate then null else s.unsubscribed_at end,
          consent_text = coalesce(s.consent_text, v_consent),
          consent_at = coalesce(s.consent_at, now()),
          updated_at = now()
      where s.id = v_sub.id
      returning * into v_sub;
    else
      v_is_new := true;
      insert into public.subscribers (
        email, status, auth_user_id, confirmed_at, unsubscribe_token_hash, consent_text, consent_at
      ) values (
        lower(trim(v_email)), 'confirmed', v_uid, now(),
        encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'),
        v_consent, now()
      )
      returning * into v_sub;
    end if;
  else
    if v_sub.status = 'pending' or (p_reactivate and v_sub.status = 'unsubscribed') then
      update public.subscribers s
      set status = 'confirmed',
          confirmed_at = coalesce(s.confirmed_at, now()),
          unsubscribed_at = null,
          updated_at = now()
      where s.id = v_sub.id
      returning * into v_sub;
    end if;
  end if;

  insert into public.preferences (
    subscriber_id, alert_premium_changes, alert_new_houses, alert_weekly_digest,
    alert_onetime_nearby, onetime_include_regular, alert_new_content, frequency, states
  ) values (
    v_sub.id, true, true, true, false, false, false, 'weekly', array['WA','OR','ID']::text[]
  ) on conflict (subscriber_id) do nothing;

  return query select v_sub.id, v_sub.email, v_sub.status, v_is_new;
end $$;
revoke all on function public.ensure_my_subscriber(text, boolean) from public;
grant execute on function public.ensure_my_subscriber(text, boolean) to authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.link_subscriber_auth();

create or replace function public.purge_unconfirmed() returns void
language sql security definer set search_path = public as $$
  delete from public.subscribers where status = 'pending' and created_at < now() - interval '7 days';
  delete from public.signin_rate_limits where created_at < now() - interval '24 hours';
$$;
revoke all on function public.sync_preferences_zip_coords() from public, anon, authenticated;
revoke all on function public.purge_unconfirmed() from public, anon, authenticated;
revoke all on function public.link_subscriber_auth() from public, anon, authenticated;
revoke all on function public.ensure_my_subscriber(text, boolean) from public, anon;
grant execute on function public.ensure_my_subscriber(text, boolean) to authenticated;

-- ---------- Separate HiBid batch health alerts migration (Dec 31, 2026; applied as 20261231215255_collector_health_hibid_batches) ----------
create or replace function public.collector_health_alerts()
 returns table(platform text, job_name text, alert_kind text, severity text, detail text, last_run_at timestamp with time zone, latest_items integer, trailing_avg numeric)
 language sql
 stable
 set search_path to 'public'
as $function$
with keyed as (
  select
    ch.platform,
    ch.job_name,
    ch.run_at,
    ch.items_found,
    ch.houses_checked,
    ch.robots_count,
    ch.http_error_count,
    ch.challenge_count,
    case
      when ch.job_name = 'collect-upcoming' and ch.platform = 'hibid' then
        coalesce(substring(ch.notes from 'batch=([01]|all)'), 'unknown')
      else ''
    end as batch_key
  from public.collector_health ch
),
ranked as (
  select
    keyed.*,
    row_number() over (partition by keyed.platform, keyed.batch_key order by keyed.run_at desc) as rn
  from keyed
),
latest as (
  select * from ranked where rn = 1
),
trail4 as (
  select
    platform,
    batch_key,
    round(avg(items_found)::numeric, 2) as avg4,
    count(*) as n4
  from ranked
  where rn between 2 and 5
  group by platform, batch_key
),
expected(platform, batch_key, job_name, max_age, first_scheduled) as (
  values
    ('hibid_area',    '',  'sweep-onetime',    interval '30 hours', timestamptz '2026-12-30 13:00:00+00'),
    ('grafe',         '',  'sweep-onetime',    interval '30 hours', timestamptz '2026-12-30 13:00:00+00'),
    ('murphy',        '',  'sweep-onetime',    interval '30 hours', timestamptz '2026-12-30 13:00:00+00'),
    ('hibid',         '0', 'collect-upcoming', interval '8 days', timestamptz '2027-01-03 14:00:00+00'),
    ('hibid',         '1', 'collect-upcoming', interval '8 days', timestamptz '2027-01-03 14:05:00+00'),
    ('proxibid',      '',  'collect-upcoming', interval '8 days', timestamptz '2027-01-03 14:05:00+00'),
    ('cyberauctions', '',  'collect-upcoming', interval '8 days', timestamptz '2027-01-03 14:05:00+00'),
    ('publicsurplus', '',  'collect-upcoming', interval '8 days', timestamptz '2027-01-03 14:05:00+00')
)
-- A. Zero results when trailing 4-run average > 0
select
  case when l.platform = 'hibid' and l.batch_key <> '' then l.platform || ' batch ' || l.batch_key else l.platform end,
  l.job_name,
  'zero_results'::text as alert_kind,
  'high'::text as severity,
  format('0 items found across %s checked (trailing 4-run avg: %s; http_err=%s, robots=%s, challenge=%s)',
         l.houses_checked, t.avg4, l.http_error_count, l.robots_count, l.challenge_count) as detail,
  l.run_at as last_run_at,
  l.items_found as latest_items,
  t.avg4 as trailing_avg
from latest l
join trail4 t on t.platform = l.platform and t.batch_key = l.batch_key
where l.items_found = 0 and t.avg4 > 0

union all

-- B. Missed scheduled run
select
  case when e.platform = 'hibid' and e.batch_key <> '' then e.platform || ' batch ' || e.batch_key else e.platform end,
  e.job_name,
  'missed_run'::text as alert_kind,
  'high'::text as severity,
  case
    when l.run_at is null then format('No runs recorded yet for %s (%s)',
      case when e.platform = 'hibid' and e.batch_key <> '' then e.platform || ' batch ' || e.batch_key else e.platform end,
      e.job_name)
    else format('Last run was %s ago (threshold: %s)', round(extract(epoch from (now() - l.run_at))/3600, 1) || 'h', e.max_age)
  end as detail,
  l.run_at as last_run_at,
  l.items_found as latest_items,
  t.avg4 as trailing_avg
from expected e
left join latest l on l.platform = e.platform and l.batch_key = e.batch_key
left join trail4 t on t.platform = e.platform and t.batch_key = e.batch_key
where (l.run_at is null and now() >= e.first_scheduled) or (l.run_at is not null and (now() - l.run_at) > e.max_age)

union all

-- C. Sharp drop (>70% below trailing 4-run average)
select
  case when l.platform = 'hibid' and l.batch_key <> '' then l.platform || ' batch ' || l.batch_key else l.platform end,
  l.job_name,
  'sharp_drop'::text as alert_kind,
  'medium'::text as severity,
  format('Items dropped >70%%: %s vs trailing 4-run avg %s', l.items_found, t.avg4) as detail,
  l.run_at as last_run_at,
  l.items_found as latest_items,
  t.avg4 as trailing_avg
from latest l
join trail4 t on t.platform = l.platform and t.batch_key = l.batch_key
where l.items_found > 0 and t.avg4 >= 3 and l.items_found < (t.avg4 * 0.30);
$function$;

revoke all on function public.collector_health_alerts() from public, anon, authenticated;
grant execute on function public.collector_health_alerts() to service_role;

-- ---------- Cron HTTP timeout migration (Dec 31, 2026; applied as 20261231215258_cron_http_timeout_120000) ----------
select cron.alter_job(job_id := 1, command := $cmd$select net.http_post(
    url := 'https://mfrusxzrwjjsiigxwxuq.supabase.co/functions/v1/collect-upcoming?batch=0',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_internal_secret('cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );$cmd$);

select cron.alter_job(job_id := 2, command := $cmd$select net.http_post(
    url := 'https://mfrusxzrwjjsiigxwxuq.supabase.co/functions/v1/collect-upcoming?batch=1',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_internal_secret('cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );$cmd$);

select cron.alter_job(job_id := 3, command := $cmd$select net.http_post(
    url := 'https://mfrusxzrwjjsiigxwxuq.supabase.co/functions/v1/send-alerts?mode=weekly',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_internal_secret('cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );$cmd$);

select cron.alter_job(job_id := 5, command := $cmd$select net.http_post(
    url := 'https://mfrusxzrwjjsiigxwxuq.supabase.co/functions/v1/send-alerts?mode=monthly',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_internal_secret('cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );$cmd$);

select cron.alter_job(job_id := 7, command := $cmd$select net.http_post(
    url := 'https://mfrusxzrwjjsiigxwxuq.supabase.co/functions/v1/sweep-onetime',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_internal_secret('cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );$cmd$);

select cron.alter_job(job_id := 8, command := $cmd$select net.http_post(
    url := 'https://mfrusxzrwjjsiigxwxuq.supabase.co/functions/v1/send-alerts?mode=instant',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_internal_secret('cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );$cmd$);

-- Reminders that arrive with the app closed (Web Push).
--
-- 1. Each browser that enables reminders saves a push subscription (save_push_subscription).
-- 2. The app uploads the account's reminders for the next days (replace_push_reminders).
-- 3. Every minute pg_cron calls POST /api/push; that function claims the reminders that are
--    due (claim_due_push, protected by a shared secret) and delivers them with Web Push.
--
-- Tables live in the private schema and are only reachable through these functions.
-- No service_role key is needed anywhere.

create table private.push_subscriptions (
  endpoint text primary key check (endpoint ~ '^https://' and length(endpoint) <= 2048),
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null check (length(p256dh) between 1 and 200),
  auth text not null check (length(auth) between 1 and 100),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user on private.push_subscriptions (user_id);

create table private.push_reminders (
  user_id uuid not null references auth.users(id) on delete cascade,
  tag text not null check (length(tag) between 1 and 300),
  send_at timestamptz not null,
  title text not null check (length(title) between 1 and 200),
  body text not null default '' check (length(body) <= 500),
  task_id text not null default '' check (length(task_id) <= 200),
  sent_at timestamptz,
  primary key (user_id, tag)
);
create index push_reminders_due on private.push_reminders (send_at) where sent_at is null;

-- Server-side settings: 'push_secret' (shared with the Vercel env PUSH_SECRET) and 'push_url'.
create table private.app_settings (key text primary key, value text not null);

alter table private.push_subscriptions enable row level security;
alter table private.push_reminders enable row level security;
alter table private.app_settings enable row level security;
revoke all on private.push_subscriptions, private.push_reminders, private.app_settings from public, anon, authenticated;

-- ——— Called by the signed-in app ———

create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise insufficient_privilege using message = 'Authentication required'; end if;
  -- A browser endpoint belongs to whoever is signed in on it now.
  insert into private.push_subscriptions(endpoint, user_id, p256dh, auth)
    values (p_endpoint, uid, p_p256dh, p_auth)
    on conflict (endpoint) do update set user_id = uid, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  -- Keep at most 10 devices per account.
  delete from private.push_subscriptions s where s.user_id = uid and s.endpoint not in (
    select s2.endpoint from private.push_subscriptions s2 where s2.user_id = uid order by s2.created_at desc limit 10);
end;
$$;

create function public.delete_push_subscription(p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise insufficient_privilege using message = 'Authentication required'; end if;
  delete from private.push_subscriptions s where s.endpoint = p_endpoint and s.user_id = auth.uid();
end;
$$;

-- Replaces the account's pending reminders. Already-sent tags are kept, so nothing is sent twice.
create function public.replace_push_reminders(items jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); inserted integer;
begin
  if uid is null then raise insufficient_privilege using message = 'Authentication required'; end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 300 then
    raise invalid_parameter_value using message = 'Invalid reminders';
  end if;
  delete from private.push_reminders r where r.user_id = uid and r.sent_at is null;
  delete from private.push_reminders r where r.user_id = uid and r.send_at < now() - interval '2 days';
  insert into private.push_reminders(user_id, tag, send_at, title, body, task_id)
    select uid, left(i->>'tag', 300), (i->>'send_at')::timestamptz, left(i->>'title', 200),
           left(coalesce(i->>'body', ''), 500), left(coalesce(i->>'task_id', ''), 200)
    from jsonb_array_elements(items) i
    where coalesce(i->>'tag', '') <> '' and coalesce(i->>'title', '') <> ''
      and (i->>'send_at')::timestamptz > now() - interval '5 minutes'
    on conflict (user_id, tag) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

-- ——— Called by /api/push (with the shared secret) ———

create function public.claim_due_push(secret text)
returns table(sub_endpoint text, sub_p256dh text, sub_auth text, title text, body text, tag text, task_id text)
language plpgsql security definer set search_path = '' as $$
declare expected text;
begin
  select value into expected from private.app_settings where key = 'push_secret';
  if expected is null or length(expected) < 32 or secret is distinct from expected then
    raise insufficient_privilege using message = 'Invalid secret';
  end if;
  return query
    with due as (
      update private.push_reminders r set sent_at = now()
      where r.sent_at is null and r.send_at <= now() and r.send_at > now() - interval '15 minutes'
      returning r.user_id, r.title, r.body, r.tag, r.task_id
    )
    select s.endpoint, s.p256dh, s.auth, due.title, due.body, due.tag, due.task_id
    from due join private.push_subscriptions s on s.user_id = due.user_id;
end;
$$;

-- Subscriptions that the push service reports as gone (HTTP 404/410).
create function public.remove_push_endpoint(secret text, p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
declare expected text;
begin
  select value into expected from private.app_settings where key = 'push_secret';
  if expected is null or length(expected) < 32 or secret is distinct from expected then
    raise insufficient_privilege using message = 'Invalid secret';
  end if;
  delete from private.push_subscriptions s where s.endpoint = p_endpoint;
end;
$$;

revoke all on function public.save_push_subscription(text, text, text) from public, anon;
revoke all on function public.delete_push_subscription(text) from public, anon;
revoke all on function public.replace_push_reminders(jsonb) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;
grant execute on function public.replace_push_reminders(jsonb) to authenticated;
revoke all on function public.claim_due_push(text) from public;
revoke all on function public.remove_push_endpoint(text, text) from public;
grant execute on function public.claim_due_push(text) to anon, authenticated;
grant execute on function public.remove_push_endpoint(text, text) to anon, authenticated;

-- ——— Every minute: ask the app to deliver due reminders ———
-- Does nothing until 'push_url' and 'push_secret' exist in private.app_settings.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'step-up-push',
  '* * * * *',
  $job$
    select net.http_post(
      url := (select value from private.app_settings where key = 'push_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select value from private.app_settings where key = 'push_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 20000
    )
    where exists (select 1 from private.app_settings where key = 'push_url')
      and exists (select 1 from private.app_settings where key = 'push_secret');
  $job$
);

-- Private calendar link (iCal) so deadlines and bills show up in Google Agenda.
--
-- The app asks for a link with create_calendar_feed(); only a SHA-256 hash of the token is
-- stored, so the link is shown once and can be revoked or replaced at any time.
-- /api/calendar calls calendar_feed(token) with the publishable key and gets back only
-- what the calendar needs: open tasks with a date and bills to pay (title, date, time, amount).

create table if not exists private.calendar_feeds (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token_hash text not null unique check (length(token_hash) = 64),
  created_at timestamptz not null default now()
);
alter table private.calendar_feeds enable row level security;
revoke all on private.calendar_feeds from public, anon, authenticated;

create or replace function public.create_calendar_feed() returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if uid is null then raise insufficient_privilege using message = 'Authentication required'; end if;
  insert into private.calendar_feeds(user_id, token_hash)
    values (uid, encode(sha256(convert_to(token, 'UTF8')), 'hex'))
    on conflict (user_id) do update set token_hash = excluded.token_hash, created_at = now();
  return token;
end;
$$;

create or replace function public.delete_calendar_feed() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise insufficient_privilege using message = 'Authentication required'; end if;
  delete from private.calendar_feeds where user_id = auth.uid();
end;
$$;

create or replace function public.has_calendar_feed() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise insufficient_privilege using message = 'Authentication required'; end if;
  return exists (select 1 from private.calendar_feeds where user_id = auth.uid());
end;
$$;

create or replace function public.calendar_feed(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
  doc jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select f.user_id into owner from private.calendar_feeds f
    where f.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  if owner is null then return null; end if;
  select w.data into doc from private.account_workspaces w where w.user_id = owner;
  return jsonb_build_object(
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object('id', t->>'id', 'title', t->>'title', 'date', t->>'date', 'time', coalesce(t->>'time', '')))
      from jsonb_array_elements(coalesce(doc->'tasks', '[]'::jsonb)) t
      where coalesce((t->>'done')::boolean, false) = false and coalesce(t->>'date', '') <> ''
    ), '[]'::jsonb),
    'bills', coalesce((
      select jsonb_agg(jsonb_build_object('id', b->>'id', 'title', b->>'title', 'dueDate', b->>'dueDate', 'amount', coalesce((b->>'amount')::bigint, 0)))
      from jsonb_array_elements(coalesce(doc->'finance'->'bills', '[]'::jsonb)) b
      where coalesce((b->>'archived')::boolean, false) = false and coalesce(b->>'paidAt', '') = '' and coalesce(b->>'dueDate', '') <> ''
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.create_calendar_feed(), public.delete_calendar_feed(), public.has_calendar_feed(), public.calendar_feed(text) from public;
grant execute on function public.create_calendar_feed(), public.delete_calendar_feed(), public.has_calendar_feed() to authenticated;
grant execute on function public.calendar_feed(text) to anon, authenticated;

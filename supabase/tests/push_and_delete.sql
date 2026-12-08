-- Rollback-only integration test for push reminders and account deletion.
-- Run against a project (or local stack) with the migrations applied:
--   psql "$DATABASE_URL" -f supabase/tests/push_and_delete.sql
begin;
select set_config('stepup.a', gen_random_uuid()::text, true), set_config('stepup.b', gen_random_uuid()::text, true);
insert into auth.users(id, email, aud, role) values
  (current_setting('stepup.a')::uuid, 'stepup-push-a@test.invalid', 'authenticated', 'authenticated'),
  (current_setting('stepup.b')::uuid, 'stepup-push-b@test.invalid', 'authenticated', 'authenticated');
delete from private.app_settings where key = 'push_secret';
insert into private.app_settings(key, value) values ('push_secret', 'test-secret-that-is-at-least-32-characters');

-- Account A: one browser, one reminder due now and one later.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('stepup.a'), 'role', 'authenticated')::text, true);
do $$
declare n integer;
begin
  perform public.save_push_subscription('https://push.example/a', 'key-a', 'auth-a');
  perform public.save_push_subscription('https://push.example/a', 'key-a2', 'auth-a2'); -- same browser again
  n := public.replace_push_reminders(jsonb_build_array(
    jsonb_build_object('tag', 'task:1', 'send_at', now() - interval '1 minute', 'title', 'Reunião', 'body', 'Agora', 'task_id', '1'),
    jsonb_build_object('tag', 'task:2', 'send_at', now() + interval '1 hour', 'title', 'Depois'),
    jsonb_build_object('tag', 'old', 'send_at', now() - interval '1 day', 'title', 'Velho')));
  if n <> 2 then raise exception 'Expected 2 reminders, got %', n; end if;
  begin
    perform count(*) from private.push_reminders;
    raise exception 'Direct table access must be denied';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Account B cannot touch A's subscription and sees nothing of A.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('stepup.b'), 'role', 'authenticated')::text, true);
do $$
begin
  perform public.delete_push_subscription('https://push.example/a');
  perform public.replace_push_reminders('[]'::jsonb);
end;
$$;

-- The dispatcher (anonymous, with the secret) claims only what is due, exactly once.
reset role;
set local role anon;
do $$
declare n integer; r record;
begin
  begin
    perform * from public.claim_due_push('wrong-secret-wrong-secret-wrong-secret');
    raise exception 'Wrong secret must be rejected';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.claim_due_push('test-secret-that-is-at-least-32-characters');
  if n <> 1 then raise exception 'Expected 1 due reminder (A, task:1), got %', n; end if;
  select * into r from public.claim_due_push('test-secret-that-is-at-least-32-characters') limit 1;
  if found then raise exception 'A reminder was delivered twice'; end if;
  begin
    perform public.replace_push_reminders('[]'::jsonb);
    raise exception 'Anonymous must not write reminders';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Re-uploading the same schedule does not resend what was already sent.
reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('stepup.a'), 'role', 'authenticated')::text, true);
do $$
begin
  perform public.replace_push_reminders(jsonb_build_array(
    jsonb_build_object('tag', 'task:1', 'send_at', now() - interval '1 minute', 'title', 'Reunião')));
end;
$$;
reset role;
do $$
declare n integer;
begin
  select count(*) into n from private.push_reminders where tag = 'task:1' and sent_at is null;
  if n <> 0 then raise exception 'Sent reminder became pending again'; end if;
  select count(*) into n from private.push_subscriptions where endpoint = 'https://push.example/a' and p256dh = 'key-a2';
  if n <> 1 then raise exception 'Subscription of A was changed or removed by B'; end if;
end;
$$;

-- Account deletion removes only the caller, with everything attached to it.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('stepup.a'), 'role', 'authenticated')::text, true);
select public.delete_own_account();
reset role;
do $$
begin
  if exists (select 1 from auth.users where id = current_setting('stepup.a')::uuid) then raise exception 'A was not deleted'; end if;
  if not exists (select 1 from auth.users where id = current_setting('stepup.b')::uuid) then raise exception 'B was deleted'; end if;
  if exists (select 1 from private.push_subscriptions where user_id = current_setting('stepup.a')::uuid) then raise exception 'Subscriptions remained'; end if;
  if exists (select 1 from private.push_reminders where user_id = current_setting('stepup.a')::uuid) then raise exception 'Reminders remained'; end if;
end;
$$;
set local role anon;
do $$
begin
  perform public.delete_own_account();
  raise exception 'Anonymous deletion must be denied';
exception when insufficient_privilege then null;
end;
$$;
reset role;
select 'Push reminders and account deletion passed' as result;
rollback;

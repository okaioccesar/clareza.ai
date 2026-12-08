-- Lets a signed-in person delete their own account (required by the App Store and Google Play).
-- Deleting the auth user cascades to private.account_workspaces. Profile photos are removed
-- by the app through the Storage API before this function is called.
create function public.delete_own_account() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise insufficient_privilege using message = 'Authentication required'; end if;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

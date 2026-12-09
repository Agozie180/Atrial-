begin;

-- Wallet and X identities can use Auth without presenting a contact email.
create or replace function private.verified_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(email) from auth.users
  where id = (select auth.uid()) and email_confirmed_at is not null
    and lower(email) not like '%@accounts.atrial.invalid';
$$;

-- Only the server calls this after verifying a Privy identity and its email code.
create function public.claim_privy_email(email_address text, privy_id text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  account_id uuid;
begin
  if email_address is null or email_address like '%@accounts.atrial.invalid' then
    return null;
  end if;

  select u.id into account_id
  from auth.users u
  where lower(u.email) = email_address and u.email_confirmed_at is not null
    and u.deleted_at is null and not u.is_sso_user
  for update;

  if account_id is null then
    return null;
  end if;

  insert into public.privy_accounts (user_id, privy_user_id)
  values (account_id, privy_id)
  on conflict do nothing;

  return (select p.user_id from public.privy_accounts p where p.user_id = account_id and p.privy_user_id = privy_id);
end;
$$;

revoke all on function public.claim_privy_email(text, text) from public, anon, authenticated;
grant execute on function public.claim_privy_email(text, text) to service_role;

commit;

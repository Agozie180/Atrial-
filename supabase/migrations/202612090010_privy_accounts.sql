begin;

create table public.privy_accounts (
  user_id uuid primary key references auth.users on delete cascade,
  privy_user_id text not null unique check (privy_user_id ~ '^did:privy:[A-Za-z0-9_-]{1,128}$')
);

alter table public.privy_accounts enable row level security;
revoke all on public.privy_accounts from public, anon, authenticated;
grant select on public.privy_accounts to authenticated;
grant select, insert on public.privy_accounts to service_role;

create policy read_own_privy_account on public.privy_accounts
  for select to authenticated using (user_id = (select auth.uid()));

-- Account creation and its Privy link must commit together. Only the Auth Admin
-- API can set app metadata. User-editable metadata never creates a link.
create function private.register_privy_account() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  privy_id text := new.raw_app_meta_data ->> 'atrial_privy_user_id';
begin
  if privy_id is not null then
    insert into public.privy_accounts (user_id, privy_user_id) values (new.id, privy_id);
  end if;
  return new;
end;
$$;

revoke all on function private.register_privy_account() from public, anon, authenticated;

create trigger register_atrial_privy_account after insert on auth.users
  for each row execute function private.register_privy_account();

commit;

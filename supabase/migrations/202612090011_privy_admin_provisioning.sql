begin;

create or replace function private.register_privy_account() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  privy_id text := new.raw_app_meta_data ->> 'atrial_privy_user_id';
begin
  if privy_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and privy_id is not distinct from (old.raw_app_meta_data ->> 'atrial_privy_user_id') then
    return new;
  end if;
  insert into public.privy_accounts (user_id, privy_user_id) values (new.id, privy_id);
  return new;
end;
$$;

-- The Auth Admin API can assign app metadata in an update after inserting the user.
drop trigger register_atrial_privy_account on auth.users;
create trigger register_atrial_privy_account after insert or update of raw_app_meta_data on auth.users
  for each row execute function private.register_privy_account();

insert into public.privy_accounts (user_id, privy_user_id)
select id, raw_app_meta_data ->> 'atrial_privy_user_id'
from auth.users where raw_app_meta_data ->> 'atrial_privy_user_id' is not null
on conflict (user_id) do nothing;

commit;

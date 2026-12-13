begin;

create function private.allocate_earn_goal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  only_goal uuid;
begin
  select (array_agg(id))[1] into only_goal
  from (select id from public.savings_goals where user_id = new.user_id limit 2) goals
  having count(*) = 1;
  if only_goal is null then return new; end if;

  if tg_table_name = 'earn_preferences' then
    update public.earn_preferences set goal_id = only_goal
      where user_id = new.user_id and wallet = new.wallet and asset = new.asset and goal_id is null;
  else
    update public.earn_preferences set goal_id = only_goal
      where user_id = new.user_id and goal_id is null;
  end if;
  return new;
end;
$$;
revoke all on function private.allocate_earn_goal() from public, anon, authenticated;

create trigger allocate_goal_on_earn_opt_in after insert on public.earn_preferences
  for each row when (new.goal_id is null) execute function private.allocate_earn_goal();
create trigger allocate_earn_on_first_goal after insert on public.savings_goals
  for each row execute function private.allocate_earn_goal();

update public.earn_preferences pref set goal_id = goal.id
from public.savings_goals goal
where pref.user_id = goal.user_id and pref.goal_id is null
  and not exists (select from public.savings_goals other where other.user_id = goal.user_id and other.id <> goal.id);

commit;

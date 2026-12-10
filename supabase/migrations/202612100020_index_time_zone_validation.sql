begin;

create table private.time_zone_names (name text primary key);
insert into private.time_zone_names (name)
select distinct name from pg_catalog.pg_timezone_names;
revoke all on private.time_zone_names from public, anon, authenticated;

create or replace function private.valid_zone(zone text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if zone is null then return false; end if;
  if exists (select from private.time_zone_names t where t.name = zone) then
    -- Keep catalog membership fast and check that PostgreSQL still accepts the cached name.
    perform pg_catalog.timezone(zone, timestamp '2000-01-01 00:00:00');
    return true;
  end if;
  -- Newly introduced zone names remain usable after a tzdata update.
  return exists (select from pg_catalog.pg_timezone_names where name = zone);
exception when invalid_parameter_value then
  return false;
end;
$$;

commit;

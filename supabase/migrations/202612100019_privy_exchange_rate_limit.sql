begin;

create table private.privy_exchange_rate_limits (
  subject_hash text primary key check (subject_hash ~ '^[a-f0-9]{64}$'),
  window_start timestamptz not null,
  requests integer not null
);
create index privy_exchange_rate_window on private.privy_exchange_rate_limits (window_start);

create function public.allow_privy_exchange(identity_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  request_count integer;
begin
  delete from private.privy_exchange_rate_limits where window_start < now() - interval '1 day';
  insert into private.privy_exchange_rate_limits as r (subject_hash, window_start, requests)
  values (identity_hash, date_trunc('minute', now()), 1)
  on conflict (subject_hash) do update set
    requests = case when r.window_start = excluded.window_start then r.requests + 1 else 1 end,
    window_start = excluded.window_start
  returning requests into request_count;
  return request_count <= 10;
end;
$$;
revoke all on function public.allow_privy_exchange(text) from public, anon, authenticated;
grant execute on function public.allow_privy_exchange(text) to service_role;

commit;

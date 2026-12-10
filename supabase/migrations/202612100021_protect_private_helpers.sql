begin;

alter table private.privy_exchange_rate_limits enable row level security;
alter table private.time_zone_names enable row level security;

commit;

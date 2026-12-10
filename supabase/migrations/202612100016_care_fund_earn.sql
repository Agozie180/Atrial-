begin;

alter table public.savings_goals add unique (user_id, id);

create table public.earn_preferences (
  user_id uuid not null references auth.users on delete cascade,
  wallet text not null check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  asset text not null check (asset in ('SOL', 'USDC', 'USDT')),
  opted_in_at timestamptz not null default clock_timestamp(),
  auto_since_slot bigint check (auto_since_slot >= 0),
  goal_id uuid,
  primary key (user_id, wallet, asset),
  foreign key (user_id, goal_id) references public.savings_goals(user_id, id) on delete set null (goal_id)
);

create table public.earn_deposits (
  user_id uuid not null references auth.users on delete cascade,
  wallet text not null check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  asset text not null check (asset in ('SOL', 'USDC', 'USDT', 'JUP')),
  signature text not null check (signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,88}$'),
  amount text not null check (amount ~ '^[1-9][0-9]{0,19}$'),
  slot bigint not null check (slot >= 0),
  block_time timestamptz,
  detected_at timestamptz not null default clock_timestamp(),
  primary key (user_id, wallet, signature, asset)
);
create index earn_deposits_recent on public.earn_deposits (user_id, wallet, slot desc);

create table public.earn_transactions (
  id uuid primary key,
  user_id uuid not null references auth.users on delete cascade,
  wallet text not null check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  asset text not null check (asset in ('SOL', 'USDC', 'USDT', 'JUP')),
  action text not null check (action in ('deposit', 'withdraw', 'redeem', 'send')),
  protocol text check (protocol = 'jupiter-lend'),
  status text not null default 'prepared' check (status in ('prepared', 'pending', 'confirmed', 'failed', 'expired', 'cancelled')),
  amount text not null check (amount ~ '^[1-9][0-9]{0,19}$'),
  expected_assets text not null check (expected_assets ~ '^[1-9][0-9]{0,19}$'),
  expected_shares text not null check (expected_shares ~ '^(0|[1-9][0-9]{0,19})$'),
  destination text not null check (destination ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  goal_id uuid,
  deposit_signature text check (deposit_signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,88}$'),
  unsigned_transaction text not null check (length(unsigned_transaction) between 20 and 1644),
  last_valid_height bigint not null check (last_valid_height > 0),
  min_sol_lamports text not null check (min_sol_lamports ~ '^[0-9]{1,20}$'),
  fee_lamports text not null check (fee_lamports ~ '^[0-9]{1,20}$'),
  signature text unique check (signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,88}$'),
  actual_assets text check (actual_assets ~ '^[0-9]{1,20}$'),
  actual_shares text check (actual_shares ~ '^[0-9]{1,20}$'),
  slot bigint check (slot >= 0),
  block_time timestamptz,
  failure text check (failure in ('chain-rejected', 'blockhash-expired', 'wallet-cancelled', 'accounting-unavailable')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, goal_id) references public.savings_goals(user_id, id) on delete set null (goal_id),
  foreign key (user_id, wallet, deposit_signature, asset) references public.earn_deposits(user_id, wallet, signature, asset),
  check ((action = 'send') = (protocol is null)),
  check ((deposit_signature is null) or action = 'deposit'),
  check (status not in ('pending', 'confirmed', 'failed') or signature is not null)
);
create unique index earn_one_in_flight on public.earn_transactions (user_id, wallet)
  where status in ('prepared', 'pending');
create unique index earn_incoming_used_once on public.earn_transactions (user_id, wallet, asset, deposit_signature)
  where deposit_signature is not null and status in ('prepared', 'pending', 'confirmed');
create index earn_transactions_owner on public.earn_transactions (user_id, wallet, created_at desc);

create table public.earn_rate_limits (
  user_id uuid not null references auth.users on delete cascade,
  bucket text not null check (bucket in ('read', 'write')),
  window_start timestamptz not null,
  requests integer not null,
  primary key (user_id, bucket)
);

alter table public.earn_preferences enable row level security;
alter table public.earn_transactions enable row level security;
alter table public.earn_deposits enable row level security;
alter table public.earn_rate_limits enable row level security;
revoke all on public.earn_preferences, public.earn_transactions, public.earn_deposits, public.earn_rate_limits from public, anon, authenticated;
grant select, insert, update on public.earn_preferences, public.earn_deposits, public.earn_transactions to service_role;

create function public.allow_earn_request(request_bucket text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  request_count integer;
begin
  if caller is null or request_bucket is null or request_bucket not in ('read', 'write') then return false; end if;
  insert into public.earn_rate_limits as r (user_id, bucket, window_start, requests)
  values (caller, request_bucket, date_trunc('minute', now()), 1)
  on conflict (user_id, bucket) do update set
    requests = case when r.window_start = excluded.window_start then r.requests + 1 else 1 end,
    window_start = excluded.window_start
  returning requests into request_count;
  return request_count <= case when request_bucket = 'read' then 24 else 8 end;
end;
$$;
revoke all on function public.allow_earn_request(text) from public, anon, authenticated;
grant execute on function public.allow_earn_request(text) to authenticated;

commit;

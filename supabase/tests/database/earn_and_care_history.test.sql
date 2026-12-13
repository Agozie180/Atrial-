begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(28);

insert into auth.users (id, email, email_confirmed_at) values
  ('eeee0000-0000-4000-8000-000000000001', 'earn-owner@example.test', now()),
  ('eeee0000-0000-4000-8000-000000000002', 'earn-manager@example.test', now());
insert into public.care_profiles (id, owner_id, name, relationship) values
  ('eeee1000-0000-4000-8000-000000000001', 'eeee0000-0000-4000-8000-000000000001', 'Test dependant', 'Sibling');
insert into public.medications (id, care_profile_id, name, dosage, start_date, dose_times, time_zone)
values ('eeee2000-0000-4000-8000-000000000001', 'eeee1000-0000-4000-8000-000000000001',
  'Sample medication', 'Example dose', current_date - 1, array[time '01:00'], 'UTC');
insert into public.medication_doses (id, medication_id, local_date, local_time, scheduled_at, time_zone, name, dosage)
values ('eeee3000-0000-4000-8000-000000000001', 'eeee2000-0000-4000-8000-000000000001',
  current_date - 1, '01:00', now() - interval '3 hours', 'UTC', 'Sample medication', 'Example dose');

set local role authenticated;
set local request.jwt.claim.sub = 'eeee0000-0000-4000-8000-000000000001';
select public.invite_caregiver('eeee1000-0000-4000-8000-000000000001', 'earn-manager@example.test', 'manage');
create temporary table invitation as select id from public.caregiver_invites where recipient_email = 'earn-manager@example.test';
select lives_ok($$ select public.revoke_caregiver_invite((select id from invitation)) $$, 'owner revokes a pending invitation');
select lives_ok($$ select public.revoke_caregiver_invite((select id from invitation)) $$, 'repeated revocation is idempotent');
select ok((select revoked_at is not null from public.caregiver_invites where id = (select id from invitation)), 'revoked invitation has a timestamp');

set local request.jwt.claim.sub = 'eeee0000-0000-4000-8000-000000000002';
select throws_ok($$ select public.accept_caregiver_invite((select id from invitation)) $$, '42501', null, 'recipient cannot accept a revoked invitation');
select is((select count(*) from public.medications where name = 'Sample medication'), 0::bigint, 'revoked invitation grants no reads');

set local request.jwt.claim.sub = 'eeee0000-0000-4000-8000-000000000001';
update invitation set id = public.invite_caregiver('eeee1000-0000-4000-8000-000000000001', 'earn-manager@example.test', 'manage');
set local request.jwt.claim.sub = 'eeee0000-0000-4000-8000-000000000002';
select throws_ok($$ select public.revoke_caregiver_invite((select id from invitation)) $$, '42501', null, 'only the owner revokes an invitation');
select lives_ok($$ select public.accept_caregiver_invite((select id from invitation)) $$, 'recipient accepts the new invitation');
select lives_ok($$ select public.record_dose('eeee3000-0000-4000-8000-000000000001', 'taken') $$, 'manager can record a dose');
select throws_ok($$ select public.record_dose('eeee3000-0000-4000-8000-000000000001', 'skipped') $$, '22023', null,
  'settled dose requires explicit undo');
select lives_ok($$ select public.undo_dose(id, status, acted_at) from public.medication_doses
  where id = 'eeee3000-0000-4000-8000-000000000001' $$, 'undo restores schedule state');
select is((select status from public.medication_doses where id = 'eeee3000-0000-4000-8000-000000000001'), 'missed', 'past due undo becomes missed');
select is((select string_agg(from_status || '>' || to_status, ',' order by id) from public.dose_status_history
  where dose_id = 'eeee3000-0000-4000-8000-000000000001'), 'pending>taken,taken>missed', 'correction retains both transitions');
select is(jsonb_array_length(public.export_my_atrial_data()->'medications'), 0, 'caregiver export excludes health records owned by another account');

set local request.jwt.claim.sub = 'eeee0000-0000-4000-8000-000000000001';
select lives_ok($$ select public.revoke_caregiver_invite((select id from invitation)) $$, 'owner revocation handles acceptance racing a pending card');
select is(jsonb_array_length(public.export_my_atrial_data()->'dose_history'), 2, 'owner export includes both dose transitions');
set local request.jwt.claim.sub = 'eeee0000-0000-4000-8000-000000000002';
select is((select count(*) from public.dose_status_history), 0::bigint, 'revoked manager cannot read the dose audit');
select throws_ok($$ select public.record_dose('eeee3000-0000-4000-8000-000000000001', 'skipped') $$, '42501', null, 'revoked manager cannot log the dose');
select throws_ok($$ select * from public.earn_transactions $$, '42501', null, 'signed-in callers cannot read or forge ledger rows over PostgREST');

reset role;
insert into public.savings_goals (id, user_id, name, target_usd) values
  ('eeee4000-0000-4000-8000-000000000001', 'eeee0000-0000-4000-8000-000000000001', 'Owner goal', 50);
select throws_ok($$ insert into public.earn_preferences (user_id, wallet, asset, goal_id) values
  ('eeee0000-0000-4000-8000-000000000002', '11111111111111111111111111111111', 'USDC', 'eeee4000-0000-4000-8000-000000000001') $$,
  '23503', null, 'database allocation rejects a different account’s goal');
insert into public.earn_preferences (user_id, wallet, asset) values
  ('eeee0000-0000-4000-8000-000000000001', '11111111111111111111111111111111', 'USDC'),
  ('eeee0000-0000-4000-8000-000000000002', '11111111111111111111111111111111', 'SOL');
select is((select goal_id from public.earn_preferences where user_id = 'eeee0000-0000-4000-8000-000000000001' and asset = 'USDC'),
  'eeee4000-0000-4000-8000-000000000001'::uuid, 'opt-in selects the only goal');
select is((select goal_id from public.earn_preferences where user_id = 'eeee0000-0000-4000-8000-000000000002' and asset = 'SOL'),
  null::uuid, 'no goal is inferred from another account');
insert into public.savings_goals (id, user_id, name, target_usd) values
  ('eeee4000-0000-4000-8000-000000000002', 'eeee0000-0000-4000-8000-000000000002', 'First goal', 40);
select is((select goal_id from public.earn_preferences where user_id = 'eeee0000-0000-4000-8000-000000000002' and asset = 'SOL'),
  'eeee4000-0000-4000-8000-000000000002'::uuid, 'creating the first goal assigns an existing position');
update public.earn_preferences set goal_id = null where user_id = 'eeee0000-0000-4000-8000-000000000001' and asset = 'USDC';
insert into public.earn_preferences (user_id, wallet, asset, auto_since_slot) values
  ('eeee0000-0000-4000-8000-000000000001', '11111111111111111111111111111111', 'USDC', 50)
  on conflict (user_id, wallet, asset) do update set auto_since_slot = excluded.auto_since_slot;
select is((select goal_id from public.earn_preferences where user_id = 'eeee0000-0000-4000-8000-000000000001' and asset = 'USDC'),
  null::uuid, 'changing Auto Earn preserves an explicit unallocation');
insert into public.savings_goals (user_id, name, target_usd) values ('eeee0000-0000-4000-8000-000000000001', 'Second goal', 20);
insert into public.earn_preferences (user_id, wallet, asset) values
  ('eeee0000-0000-4000-8000-000000000001', '11111111111111111111111111111111', 'USDT');
select is((select goal_id from public.earn_preferences where user_id = 'eeee0000-0000-4000-8000-000000000001' and asset = 'USDT'),
  null::uuid, 'opt-in does not guess between multiple goals');

insert into public.earn_transactions (id, user_id, wallet, asset, action, protocol, amount, expected_assets, expected_shares,
  destination, unsigned_transaction, last_valid_height, min_sol_lamports, fee_lamports)
values ('eeee5000-0000-4000-8000-000000000001', 'eeee0000-0000-4000-8000-000000000001', '11111111111111111111111111111111',
  'USDC', 'deposit', 'jupiter-lend', '1000000', '1000000', '999999', '11111111111111111111111111111111', repeat('A', 24), 100, '5000', '5000');
select throws_ok($$ insert into public.earn_transactions (id, user_id, wallet, asset, action, protocol, amount, expected_assets, expected_shares,
  destination, unsigned_transaction, last_valid_height, min_sol_lamports, fee_lamports)
values ('eeee5000-0000-4000-8000-000000000002', 'eeee0000-0000-4000-8000-000000000001', '11111111111111111111111111111111',
  'USDC', 'deposit', 'jupiter-lend', '1000000', '1000000', '999999', '11111111111111111111111111111111', repeat('B', 24), 100, '5000', '5000') $$,
  '23505', null, 'concurrent requests cannot create multiple in-flight transactions per wallet');

select is((select count(*) from pg_class c join pg_namespace n on c.relnamespace = n.oid
  where n.nspname = 'private' and c.relname in ('privy_exchange_rate_limits', 'time_zone_names') and c.relrowsecurity),
  2::bigint, 'private helper tables also have row-level security enabled');
set local role service_role;
select ok(public.allow_privy_exchange(repeat('a', 64)), 'service credentials can use the protected exchange throttle');
select is((select sum(public.allow_privy_exchange(repeat('a', 64))::integer) from generate_series(1, 10)),
  9::bigint, 'the throttle denies the eleventh exchange in the same window');
reset role;

select * from finish();
rollback;

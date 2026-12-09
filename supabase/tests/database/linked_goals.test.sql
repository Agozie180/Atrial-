begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

insert into auth.users (id, email, email_confirmed_at) values
  ('60000000-0000-4000-8000-000000000001', 'atrial-goal-owner@example.test', now()),
  ('60000000-0000-4000-8000-000000000002', 'atrial-goal-caregiver@example.test', now());
insert into public.care_profiles (id, owner_id, kind, name, relationship) values
  ('60000000-0000-4000-8000-000000000003', '60000000-0000-4000-8000-000000000001', 'dependant', 'Shared dependant', 'Parent');
insert into public.caregiver_access (care_profile_id, caregiver_id, recipient_email, permission) values
  ('60000000-0000-4000-8000-000000000003', '60000000-0000-4000-8000-000000000002', 'atrial-goal-caregiver@example.test', 'manage');
insert into public.appointments (id, care_profile_id, purpose, hospital, scheduled_at, time_zone) values
  ('60000000-0000-4000-8000-000000000004', '60000000-0000-4000-8000-000000000003', 'Eye exam', 'Test clinic', now() + interval '1 day', 'UTC');
insert into public.medical_tests (id, care_profile_id, name, laboratory, scheduled_at, time_zone) values
  ('60000000-0000-4000-8000-000000000005', '60000000-0000-4000-8000-000000000003', 'Lab panel', 'Test lab', now() + interval '1 day', 'UTC');

set local role authenticated;
set local request.jwt.claim.sub = '60000000-0000-4000-8000-000000000001';
select lives_ok($$insert into public.savings_goals (name, target_usd, appointment_id)
  values ('Eye exam', 85, '60000000-0000-4000-8000-000000000004')$$,
  'a profile owner can attach a private goal to an appointment');
select lives_ok($$insert into public.savings_goals (name, target_usd, medical_test_id)
  values ('Lab panel', 100, '60000000-0000-4000-8000-000000000005')$$,
  'a profile owner can attach a private goal to a lab test');
select is((select saved_usd from public.savings_goals where name = 'Lab panel'), 0::numeric,
  'goals created without a saved amount start at zero');
select lives_ok($$update public.savings_goals set saved_usd = 25.75 where name = 'Lab panel'$$,
  'the profile owner can update the amount saved');
select throws_ok($$update public.savings_goals set saved_usd = -0.01 where name = 'Lab panel'$$, '23514', null,
  'a saved amount cannot be negative');
select throws_ok($$insert into public.savings_goals (name, target_usd, appointment_id)
  values ('Duplicate goal', 100, '60000000-0000-4000-8000-000000000004')$$, '23505', null,
  'only one savings goal can point to an appointment');
select throws_ok($$insert into public.savings_goals (name, target_usd, appointment_id, medical_test_id)
  values ('Combined goal', 100, '60000000-0000-4000-8000-000000000004', '60000000-0000-4000-8000-000000000005')$$, '23514', null,
  'a savings goal can have at most one source');

set local request.jwt.claim.sub = '60000000-0000-4000-8000-000000000002';
select is((select count(*) from public.appointments where purpose = 'Eye exam'), 1::bigint, 'a managing caregiver can see the shared appointment');
select is((select count(*) from public.savings_goals where name in ('Eye exam', 'Lab panel')), 0::bigint,
  'a managing caregiver cannot read the owner’s savings goals');
select throws_ok($$insert into public.savings_goals (name, target_usd, appointment_id)
  values ('Caregiver goal', 100, '60000000-0000-4000-8000-000000000004')$$, '42501', null,
  'a managing caregiver can only attach goals to their own care events');

reset role;
delete from public.medical_tests where id = '60000000-0000-4000-8000-000000000005';
set local role authenticated;
set local request.jwt.claim.sub = '60000000-0000-4000-8000-000000000001';
select is((select saved_usd from public.savings_goals where name = 'Lab panel' and medical_test_id is null), 25.75::numeric,
  'deleting a care event clears its reference and preserves saved progress');
select lives_ok($$update public.savings_goals set target_usd = 110 where name = 'Lab panel'$$,
  'the owner can continue editing the detached goal');

reset role;
select * from finish();
rollback;

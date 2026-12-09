begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
set local timezone = 'UTC';
select plan(51);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-000000000001', 'atrial-sql-owner@example.test', now(), '{"display_name":"Test owner","time_zone":"Africa/Lagos"}'),
  ('00000000-0000-4000-8000-000000000002', 'atrial-sql-viewer@example.test', now(), '{}'),
  ('00000000-0000-4000-8000-000000000003', 'atrial-sql-caregiver@example.test', now(), '{}'),
  ('00000000-0000-4000-8000-000000000004', 'atrial-sql-outsider@example.test', now(), '{}'),
  ('00000000-0000-4000-8000-000000000005', 'atrial-sql-unverified@example.test', null, '{}');
insert into public.care_profiles (id, owner_id, kind, name, relationship, time_zone) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'dependant', 'Shared dependant', 'Parent', 'UTC'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'dependant', 'Private dependant', 'Child', 'UTC');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select is((select time_zone from public.care_profiles where kind = 'self'), 'Africa/Lagos', 'verified signup metadata sets up a personal profile');
select lives_ok($$ insert into public.care_profiles (name, relationship, time_zone)
  values ('New dependant', 'Sibling', 'Africa/Lagos') returning id $$,
  'the profile owner can create a dependant and return its ID');
select lives_ok($$ insert into public.medications
  (care_profile_id, name, dosage, start_date, dose_times, time_zone)
  values ('10000000-0000-4000-8000-000000000001', 'Test medication', 'One test dose', current_date, array[time '08:00',time '09:00'], 'UTC') $$,
  'owner can create a medication plan for a dependant');
select lives_ok($$ select public.refresh_care_profile('10000000-0000-4000-8000-000000000001') $$, 'on-demand schedule reconciliation works for the owner');
select is((select count(*)::integer from public.medication_doses where local_date = current_date and name = 'Test medication'),
  2, 'a daily plan materialises its two dose times');
select lives_ok($$ select public.record_dose(
  (select id from public.medication_doses where name = 'Test medication' and local_date = current_date and local_time = '08:00'), 'taken') $$,
  'owner can record a dose');
select is((select status from public.health_timeline where title = 'Test medication' and status = 'taken'),
  'taken', 'recorded doses are visible in the timeline');
select lives_ok($$ update public.medications set dose_times = array[time '10:00']
  where name = 'Test medication' $$, 'owner can revise the schedule');
select lives_ok($$ select public.refresh_care_profile('10000000-0000-4000-8000-000000000001') $$, 'revised schedule materialises again');
select is((select local_time::text from public.medication_doses where name = 'Test medication' and local_date = current_date + 1),
  '10:00:00', 'a revision replaces pending future doses');
select is((select count(*)::integer from public.medication_doses where name = 'Test medication' and status = 'taken'),
  1, 'a revision preserves recorded doses');
create temporary table retained_dose as select id from public.medication_doses
where name = 'Test medication' and local_date = current_date + 1 and local_time = '10:00';
select lives_ok($$ update public.medications set dose_times = array[time '10:00', time '18:00'],
  refill_date = (now() - interval '9 hours')::date where name = 'Test medication' $$,
  'owner can extend the schedule and enter a refill date');
select lives_ok($$ select public.refresh_care_profile('10000000-0000-4000-8000-000000000001') $$,
  'reminder refresh updates the extended schedule and refill');
select is((select id from public.medication_doses where name = 'Test medication' and local_date = current_date + 1 and local_time = '10:00'),
  (select id from retained_dose), 'unchanged future doses retain their identity and delivery references');
select is((select count(*)::integer from public.notifications where kind = 'refill' and body like '%Test medication%'),
  1, 'a refill reminder uses the selected date at 09:00 in the plan timezone');
select lives_ok($$ insert into public.appointments
  (care_profile_id, purpose, hospital, scheduled_at, time_zone, reminder_minutes)
  values ('10000000-0000-4000-8000-000000000001', 'Reminder test visit', 'Test clinic', now() + interval '2 hours', 'UTC', 1440) $$,
  'owner can schedule a visit with an advance reminder');
select throws_ok($$ insert into public.appointments
  (care_profile_id, purpose, hospital, scheduled_at, time_zone, follow_up_to)
  values ('10000000-0000-4000-8000-000000000002', 'Invalid follow-up', 'Test clinic', now(), 'UTC',
    (select id from public.appointments where purpose = 'Reminder test visit')) $$, '23503', null,
  'follow-up foreign key keeps appointments within a care profile');
select lives_ok($$ insert into public.savings_goals (name, target_usd) values ('Private test goal', 500) $$, 'healthcare goals are account-owned');
select lives_ok($$ select public.invite_caregiver('10000000-0000-4000-8000-000000000001', 'atrial-sql-viewer@example.test', 'view') $$,
  'owner can issue a viewer invitation');
select lives_ok($$ select public.invite_caregiver('10000000-0000-4000-8000-000000000001', 'atrial-sql-caregiver@example.test', 'manage') $$,
  'owner can issue a management invitation');
select lives_ok($$ select public.invite_caregiver('10000000-0000-4000-8000-000000000001', 'atrial-sql-unverified@example.test', 'manage') $$,
  'issuing an invitation works without revealing who has an account');
select throws_ok($$ select public.run_reminder_tick() $$, '42501', null, 'only server credentials can run the global worker');
select lives_ok($$ insert into public.push_subscriptions (endpoint, p256dh, auth_key)
  values ('https://fcm.googleapis.com/fcm/send/atrial-sql-example', repeat('A', 87), repeat('A', 22)) $$, 'an owner can register their device');

reset role;
select public.run_reminder_tick();
select public.run_reminder_tick();
select is((select count(*)::integer from public.notifications where body like '%Reminder test visit%'), 1, 'repeat scheduler ticks deduplicate in-app reminders');
select is((select count(*)::integer from public.push_deliveries d join public.notifications n on n.id = d.notification_id
  where n.body like '%Reminder test visit%'), 1, 'a reminder is queued once per subscription');
create temporary table test_claims as select * from public.claim_push_deliveries(50);
select is((select count(*)::integer from test_claims c join public.notifications n on n.id = c.notification_id
  where n.body like '%Reminder test visit%'), 1, 'a worker can lease the due reminder');
select is((select count(*)::integer from public.claim_push_deliveries(50) c join public.notifications n on n.id = c.notification_id
  where n.body like '%Reminder test visit%'), 0, 'another worker cannot lease the same reminder');
select public.finish_push_delivery(c.delivery_id, c.lease, 'retry')
from test_claims c join public.notifications n on n.id = c.notification_id where n.body like '%Reminder test visit%';
select ok((select d.next_attempt_at > now() and d.lease_token is null and d.sent_at is null
  from public.push_deliveries d join public.notifications n on n.id = d.notification_id where n.body like '%Reminder test visit%'),
  'transient failures release the lease and schedule a retry');
insert into public.medication_doses (medication_id, local_date, local_time, scheduled_at, time_zone, name, dosage)
select id, (now() - interval '3 hours')::date, (now() - interval '3 hours')::time(0), now() - interval '3 hours', 'UTC', 'Overdue test dose', dosage
from public.medications where name = 'Test medication' and care_profile_id = '10000000-0000-4000-8000-000000000001'
on conflict do nothing;
select public.run_reminder_tick();
select is((select status from public.medication_doses where name = 'Overdue test dose'), 'missed', 'unrecorded settled doses become missed');
create temporary table test_invites as select id, recipient_email from public.caregiver_invites
where care_profile_id = '10000000-0000-4000-8000-000000000001';
grant select on test_invites to authenticated;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000004';
select is((select count(*)::integer from public.care_profiles where kind = 'dependant'), 0, 'unrelated users cannot read dependant profiles');
select is((select count(*)::integer from public.health_timeline), 0, 'the timeline respects underlying row-level security');
select is((select count(*)::integer from public.notifications), 0, 'notifications are private to their recipient');
select is((select count(*)::integer from public.savings_goals), 0, 'unrelated users cannot see savings goals');
select throws_ok($$ select public.accept_caregiver_invite((select id from test_invites where recipient_email = 'atrial-sql-viewer@example.test')) $$,
  '42501', null, 'an invitation ID does not grant access to an unrelated account');
select throws_ok($$ select public.remove_caregiver('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004') $$,
  '42501', null, 'an unrelated user cannot inspect a profile through membership operations');

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000005';
select is((select count(*)::integer from public.caregiver_invites), 0, 'an unverified email cannot read its invitation');
select throws_ok($$ select public.accept_caregiver_invite((select id from test_invites where recipient_email = 'atrial-sql-unverified@example.test')) $$,
  '42501', null, 'an unverified email cannot accept an invitation');

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
select lives_ok($$ select public.accept_caregiver_invite((select id from test_invites where recipient_email = 'atrial-sql-viewer@example.test')) $$,
  'verified viewer can accept');
select is((select name from public.care_profiles where kind = 'dependant'), 'Shared dependant', 'caregiver only sees the shared dependant');
select is((select count(*)::integer from public.appointments where purpose = 'Reminder test visit'), 1, 'view permission allows reading shared visits');
select throws_ok($$ insert into public.medical_tests (care_profile_id, name, laboratory, scheduled_at, time_zone)
  values ('10000000-0000-4000-8000-000000000001', 'Forbidden write', 'Test lab', now(), 'UTC') $$,
  '42501', null, 'view permission cannot write shared tests');
select is((select count(*)::integer from public.notifications), 0, 'a caregiver has no access to the owner’s reminder inbox');

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
select lives_ok($$ select public.accept_caregiver_invite((select id from test_invites where recipient_email = 'atrial-sql-caregiver@example.test')) $$,
  'verified care manager can accept');
select lives_ok($$ insert into public.medical_tests (care_profile_id, name, laboratory, scheduled_at, time_zone)
  values ('10000000-0000-4000-8000-000000000001', 'Caregiver test', 'Test lab', now(), 'UTC') $$, 'manage permission allows recording a test');
select lives_ok($$ update public.medical_tests set status = 'completed' where name = 'Caregiver test' $$, 'care manager can complete a test');
select is((select status from public.health_timeline where title = 'Caregiver test'), 'completed', 'completed test appears in the shared timeline');
select is((select count(*)::integer from public.savings_goals), 0, 'manager role does not share Care Fund data');
select throws_ok($$ select public.invite_caregiver('10000000-0000-4000-8000-000000000001', 'someone@example.test', 'manage') $$,
  '42501', null, 'care managers cannot invite anyone else');

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select lives_ok($$ select public.remove_caregiver('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003') $$,
  'profile owner can revoke a caregiver');
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
select is((select count(*)::integer from public.health_timeline), 0, 'revocation removes access to the timeline immediately');
select throws_ok($$ select public.refresh_care_profile('10000000-0000-4000-8000-000000000001') $$,
  '42501', null, 'revoked caregivers cannot refresh or generate care data');

reset role;
select * from finish();
rollback;

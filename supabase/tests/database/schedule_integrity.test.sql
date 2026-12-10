begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
set local timezone = 'UTC';
select plan(35);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-9000-000000000001', 'atrial-integrity-owner@example.test', now());
insert into public.care_profiles (id, owner_id, kind, name, relationship) values
  ('10000000-0000-4000-9000-000000000001', '00000000-0000-4000-9000-000000000001', 'dependant', 'Test profile', 'Parent');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-9000-000000000001';
select ok(private.valid_zone('Africa/Lagos') and private.valid_zone('America/New_York') and private.valid_zone('UTC'),
  'named zones remain available to care writes');
select is(private.valid_zone('Invalid/Example'), false, 'an unknown zone is rejected');
select is(private.valid_zone(null), false, 'a null zone is rejected');
select throws_ok($$ select * from private.time_zone_names $$, '42501', null, 'authenticated accounts cannot query the internal zone table');
select lives_ok($$ insert into public.appointments (care_profile_id, purpose, hospital, scheduled_at, time_zone, reminder_minutes)
  values ('10000000-0000-4000-9000-000000000001', 'Original appointment', 'Clinic', now() + interval '2 hours', 'UTC', 1440) $$,
  'an appointment with an advance reminder can be scheduled');
select throws_ok($$ insert into public.appointments (care_profile_id, purpose, hospital, scheduled_at, time_zone, follow_up_to)
  select care_profile_id, 'Invalid follow-up', 'Clinic', scheduled_at - interval '1 hour', 'UTC', id
  from public.appointments where purpose = 'Original appointment' $$,
  '23514', 'Schedule the follow-up after the original appointment.', 'the database rejects a follow-up before its parent');
select lives_ok($$ insert into public.appointments (care_profile_id, purpose, hospital, scheduled_at, time_zone, follow_up_to)
  select care_profile_id, 'Follow-up appointment', 'Clinic', scheduled_at + interval '1 hour', 'UTC', id
  from public.appointments where purpose = 'Original appointment' $$, 'a later appointment can be linked to its parent');
select throws_ok($$ update public.appointments set scheduled_at = now() + interval '4 hours' where purpose = 'Original appointment' $$,
  '23514', 'Schedule the original appointment before its follow-up visits.', 'editing the parent preserves the follow-up order');
select throws_ok($$ update public.appointments set scheduled_at = now() + interval '1 hour' where purpose = 'Follow-up appointment' $$,
  '23514', 'Schedule the follow-up after the original appointment.', 'editing a follow-up preserves the order');

select lives_ok($$ insert into public.push_subscriptions (endpoint, p256dh, auth_key)
  values ('https://fcm.googleapis.com/fcm/send/atrial-integrity-test', repeat('A', 87), repeat('A', 22)) $$,
  'a device can subscribe to reminders');
select public.refresh_care_profile('10000000-0000-4000-9000-000000000001');
create temporary table initial_reminder as select id from public.notifications where kind = 'appointment';
select is((select count(*)::integer from initial_reminder), 1, 'the advance reminder is visible');
update public.appointments set reminder_minutes = 0 where purpose = 'Original appointment';
select is((select count(*)::integer from public.notifications), 0, 'moving a reminder later hides the stale inbox item');
reset role;
select is((select count(*)::integer from public.claim_push_deliveries(50) c join public.notifications n on n.id = c.notification_id
  where n.care_profile_id = '10000000-0000-4000-9000-000000000001'), 0, 'the worker does not claim the now-premature push');

set local role authenticated;
update public.appointments set reminder_minutes = 1440, purpose = 'Updated appointment' where purpose = 'Original appointment';
select public.refresh_care_profile('10000000-0000-4000-9000-000000000001');
select is((select id from public.notifications where kind = 'appointment'), (select id from initial_reminder),
  'changing a reminder reuses its inbox identity');
select ok((select body like '%Updated appointment%' from public.notifications where kind = 'appointment'), 'the reminder reflects an updated title');
update public.appointments set status = 'cancelled' where purpose = 'Updated appointment';
select is((select count(*)::integer from public.notifications), 0, 'cancelling the source removes its reminder from the inbox');
select throws_ok($$ insert into public.appointments (care_profile_id, purpose, hospital, scheduled_at, time_zone, follow_up_to)
  select care_profile_id, 'Invalid cancelled follow-up', 'Clinic', scheduled_at + interval '1 day', 'UTC', id
  from public.appointments where purpose = 'Updated appointment' $$,
  '23514', 'That appointment is unavailable for follow-up.', 'a cancelled appointment cannot start a follow-up');
update public.appointments set status = 'scheduled' where purpose = 'Updated appointment';
update public.notifications set read_at = now() where kind = 'appointment';
reset role;
select is((select count(*)::integer from public.claim_push_deliveries(50) c join public.notifications n on n.id = c.notification_id
  where n.care_profile_id = '10000000-0000-4000-9000-000000000001'), 0, 'reading the inbox item suppresses its pending device alert');

insert into public.medications (care_profile_id, name, dosage, start_date, dose_times, time_zone) values
  ('10000000-0000-4000-9000-000000000001', 'DST plan', 'One tablet', '2025-03-09',
    array[time '02:30', time '03:30'], 'America/New_York'),
  ('10000000-0000-4000-9000-000000000001', 'Old plan', 'Old dosage', current_date - 2,
    array[time '07:00'], 'UTC');
update public.medications set schedule_from = start_date::timestamp at time zone time_zone
where name in ('DST plan', 'Old plan');
select private.materialize_medication_doses(m, '2025-03-09', '2025-03-09', 'infinity')
from public.medications m where name = 'DST plan';
select is((select count(*)::integer from public.medication_doses where name = 'DST plan'), 1,
  'a spring-forward collision produces one scheduled dose');
select is((select local_time from public.medication_doses where name = 'DST plan'), time '03:30',
  'the coincident dose keeps its valid local time');
select is((select scheduled_at from public.medication_doses where name = 'DST plan'), '2025-03-09 07:30:00+00'::timestamptz,
  'the merged dose is scheduled for the correct instant');

set local role authenticated;
update public.medications set name = 'New plan', dosage = 'New dosage', dose_times = array[time '08:00'] where name = 'Old plan';
select is((select count(*)::integer from public.medication_doses where name = 'Old plan' and dosage = 'Old dosage'
  and status = 'missed' and local_date < current_date), 2, 'editing after a gap materialises elapsed doses using the old plan');
select public.refresh_care_profile('10000000-0000-4000-9000-000000000001');
select is((select local_time from public.medication_doses where name = 'New plan' and local_date = current_date + 1),
  time '08:00', 'the new plan supplies the next dose');

insert into public.medications (care_profile_id, name, dosage, start_date, dose_times, time_zone, reminder_minutes)
values ('10000000-0000-4000-9000-000000000001', 'Travelling medication', 'One tablet', current_date,
  array[(date_trunc('minute', now() + interval '30 minutes') at time zone 'UTC')::time], 'UTC', 60);
select public.refresh_care_profile('10000000-0000-4000-9000-000000000001');
create temporary table original_dose_reminder as select id, source_id from public.notifications where kind = 'dose' and body like '%Travelling medication%';
select is((select count(*)::integer from original_dose_reminder), 1, 'one reminder is generated for the original time zone');
update public.medications set time_zone = 'Africa/Lagos',
  dose_times = array[(date_trunc('minute', now() + interval '30 minutes') at time zone 'Africa/Lagos')::time]
where name = 'Travelling medication';
select public.refresh_care_profile('10000000-0000-4000-9000-000000000001');
select is((select id from public.notifications where kind = 'dose' and body like '%Travelling medication%'),
  (select id from original_dose_reminder), 'moving dose time zones preserves the reminder for the same instant');
select isnt((select source_id from public.notifications where kind = 'dose' and body like '%Travelling medication%'),
  (select source_id from original_dose_reminder), 'the existing reminder opens the updated dose');

reset role;
select is((select count(*)::integer from public.push_deliveries d join original_dose_reminder n on n.id = d.notification_id), 1,
  'the device delivery remains unique across a schedule time zone change');

set local role authenticated;
insert into public.medications (care_profile_id, name, dosage, start_date, end_date, frequency, interval_days, dose_times, time_zone, reminder_minutes) values
  ('10000000-0000-4000-9000-000000000001', 'Week preview plan', 'One tablet', current_date + 2, current_date + 10,
    'interval', 2, array[time '09:00'], 'UTC', 0),
  ('10000000-0000-4000-9000-000000000001', 'Far time zone plan', 'One tablet', current_date + 8, current_date + 8,
    'daily', 1, array[time '13:00'], 'Pacific/Kiritimati', 0);
select public.refresh_care_profile('10000000-0000-4000-9000-000000000001');
select is((select count(*)::integer from public.medication_doses where name = 'Week preview plan'), 0,
  'the normal refresh retains its shorter window');
select lives_ok($$ select public.refresh_care_profile('10000000-0000-4000-9000-000000000001', 7) $$,
  'the owner can prepare a week of upcoming doses');
select is((select array_agg(local_date order by local_date) from public.medication_doses where name = 'Week preview plan'),
  array[current_date + 2, current_date + 4, current_date + 6], 'the week respects intervals and the preview boundary');
select is((select scheduled_at from public.medication_doses where name = 'Far time zone plan'),
  ((current_date + 7) + time '23:00') at time zone 'UTC', 'the final preview day includes doses across the date line');
select public.refresh_care_profile('10000000-0000-4000-9000-000000000001', 7);
select is((select count(*)::integer from public.medication_doses where name = 'Week preview plan'), 3, 'reopening the preview reuses existing doses');
select is((select count(*)::integer from public.notifications where body like '%Week preview plan%'), 0, 'previewing doses does not send early reminders');
select throws_ok($$ select public.refresh_care_profile('10000000-0000-4000-9000-000000000001', 8) $$,
  '22023', 'Select up to seven upcoming days', 'the preview window is bounded');
select throws_ok($$ select public.refresh_care_profile('10000000-0000-4000-9000-000000000099', 7) $$,
  '42501', 'Care profile not available', 'a user cannot prepare a schedule for an unavailable profile');

reset role;
select * from finish();
rollback;

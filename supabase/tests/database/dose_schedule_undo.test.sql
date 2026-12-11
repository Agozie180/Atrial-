begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);

insert into auth.users (id, email, email_confirmed_at)
values ('d0500000-0000-4000-8000-000000000001', 'dose-schedule-undo@example.test', now());

set local role authenticated;
set local request.jwt.claim.sub = 'd0500000-0000-4000-8000-000000000001';

create temporary table fixture_dates as
select name as zone, (now() at time zone name)::date as local_day,
  ((now() + interval '45 minutes') at time zone name)::time(0) as old_time,
  ((now() + interval '90 minutes') at time zone name)::time(0) as new_time
from (values ('UTC'), ('Etc/GMT+8'), ('Asia/Tokyo')) zones(name)
where (now() at time zone name)::time between time '05:00' and time '19:30'
limit 1;

insert into public.medications (care_profile_id, name, dosage, start_date, dose_times, time_zone, reminder_minutes)
select p.id, plans.name, 'Example dose', local_day, array[old_time], zone, 60
from public.care_profiles p cross join fixture_dates cross join (values ('Archive test'), ('Reschedule test')) plans(name)
where p.owner_id = auth.uid();

select public.refresh_care_profile(id) from public.care_profiles where owner_id = auth.uid();
create temporary table original_doses as
select d.id, d.name, d.medication_id from public.medication_doses d join fixture_dates f on d.local_date = f.local_day;

select is((select count(*) from public.notifications n join original_doses o on n.source_id = o.id), 2::bigint,
  'the original doses have due reminders before schedule changes');
select public.record_dose(id, 'skipped') from original_doses;
update public.medications set archived_at = now() where name = 'Archive test';
update public.medications set dose_times = array[(select new_time from fixture_dates)] where name = 'Reschedule test';

select is((select count(*) from public.medication_doses d join original_doses o using (id)
  where d.superseded and d.status = 'skipped'), 2::bigint, 'obsolete logged doses keep their log but leave the active schedule');
select is((select count(*) from public.notifications n join original_doses o on n.source_id = o.id), 0::bigint,
  'obsolete dose reminders leave the inbox');

select public.undo_dose(d.id, d.status, d.acted_at)
from public.medication_doses d join original_doses o using (id);
select public.refresh_care_profile(id) from public.care_profiles where owner_id = auth.uid();

select is((select count(*) from public.medication_doses d join original_doses o using (id)
  where d.status = 'cancelled' and d.superseded and d.acted_at is null), 2::bigint,
  'undo cancels both archived and rescheduled doses');
select is((select count(*) from public.medication_doses d join fixture_dates f on f.local_day = d.local_date
  where d.name = 'Archive test' and not d.superseded), 0::bigint, 'an archived plan stays out of the active schedule');
select is((select d.local_time from public.medication_doses d join fixture_dates f on f.local_day = d.local_date
  where d.name = 'Reschedule test' and not d.superseded and d.status = 'pending'),
  (select new_time from fixture_dates), 'one active dose remains at the new time');
select is((select count(*) from public.dose_status_history h join original_doses o on h.dose_id = o.id
  where h.from_status = 'skipped' and h.to_status = 'cancelled'), 2::bigint, 'undo records both cancellations in history');
select throws_ok($$ select public.record_dose((select id from original_doses where name = 'Archive test'), 'taken') $$,
  '22023', null, 'the old dose cannot be recorded again');

update public.medications set dose_times = array[(select old_time from fixture_dates)] where name = 'Reschedule test';
select public.refresh_care_profile(id) from public.care_profiles where owner_id = auth.uid();
select is((select count(*) from public.medication_doses d join fixture_dates f on f.local_day = d.local_date and f.old_time = d.local_time
  where d.name = 'Reschedule test' and not d.superseded and d.status = 'pending'), 1::bigint,
  'a valid schedule can later reuse the original time without changing the historical dose');

select * from finish();
rollback;

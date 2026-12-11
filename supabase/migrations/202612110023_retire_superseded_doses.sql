begin;

alter table public.medication_doses
  add column superseded boolean not null default false,
  drop constraint medication_doses_status_check,
  add constraint medication_doses_status_check
    check (status in ('pending', 'taken', 'skipped', 'missed', 'cancelled')),
  add constraint medication_doses_cancelled_is_superseded check (status <> 'cancelled' or superseded);

alter table public.dose_status_history
  drop constraint dose_status_history_from_status_check,
  drop constraint dose_status_history_to_status_check,
  add constraint dose_status_history_from_status_check
    check (from_status in ('pending', 'taken', 'skipped', 'missed', 'cancelled')),
  add constraint dose_status_history_to_status_check
    check (to_status in ('pending', 'taken', 'skipped', 'missed', 'cancelled'));

alter table public.medication_doses drop constraint medication_doses_medication_id_local_date_local_time_key;
create unique index one_non_cancelled_dose_at_local_time on public.medication_doses (medication_id, local_date, local_time)
  where status <> 'cancelled';

create function private.dose_matches_schedule(plan public.medications, dose public.medication_doses) returns boolean
language sql stable set search_path = '' as $$
  select plan.archived_at is null
    and dose.local_date >= plan.start_date and (plan.end_date is null or dose.local_date <= plan.end_date)
    and dose.local_time = any(plan.dose_times)
    and (dose.local_date + dose.local_time) at time zone plan.time_zone = dose.scheduled_at
    and (
      plan.frequency = 'daily'
      or (plan.frequency = 'weekdays' and extract(isodow from dose.local_date)::smallint = any(plan.weekdays))
      or (plan.frequency = 'interval' and (dose.local_date - plan.start_date) % plan.interval_days = 0)
    );
$$;
revoke all on function private.dose_matches_schedule(public.medications, public.medication_doses)
from public, anon, authenticated;

-- Retire any doses already left active after an archive or schedule change.
with retired as (
  update public.medication_doses d
  set superseded = true, status = case when d.status in ('pending', 'missed') then 'cancelled' else d.status end
  from public.medications m
  where m.id = d.medication_id
    and d.scheduled_at > coalesce(m.archived_at, m.schedule_from)
    and not private.dose_matches_schedule(m, d)
  returning d.medication_id, d.status
)
update public.medications m set generated_through = null
where m.archived_at is null and exists (
  select from retired d where d.medication_id = m.id and d.status = 'cancelled'
);

create or replace function private.reminder_source(
  reminder_kind text, source uuid, profile uuid, reference_time timestamptz
) returns table (due_at timestamptz, actionable boolean)
language sql stable set search_path = '' as $$
  select d.scheduled_at - make_interval(mins => m.reminder_minutes), d.status = 'pending'
  from public.medication_doses d join public.medications m on m.id = d.medication_id
  where reminder_kind = 'dose' and d.id = source and m.care_profile_id = profile
    and d.scheduled_at = reference_time and m.reminder_minutes is not null and not d.superseded
    and (m.archived_at is null or d.status <> 'pending')
  union all
  select a.scheduled_at - make_interval(mins => a.reminder_minutes), a.status = 'scheduled'
  from public.appointments a where reminder_kind = 'appointment' and a.id = source and a.care_profile_id = profile
    and a.scheduled_at = reference_time and a.status <> 'cancelled' and a.reminder_minutes is not null
  union all
  select t.scheduled_at - make_interval(mins => t.reminder_minutes), t.status = 'scheduled'
  from public.medical_tests t where reminder_kind = 'test' and t.id = source and t.care_profile_id = profile
    and t.scheduled_at = reference_time and t.status <> 'cancelled' and t.reminder_minutes is not null
  union all
  select m.refill_at, true from public.medications m
  where reminder_kind = 'refill' and m.id = source and m.care_profile_id = profile
    and m.refill_at = reference_time and m.archived_at is null;
$$;

create or replace function private.materialize_medication_doses(
  plan public.medications, first_day date, through_day date, cutoff timestamptz
) returns void
language sql set search_path = '' as $$
  with occurrences as (
    select distinct on (s.instant) d.day::date as local_date, t.dose_time as local_time, s.instant
    from pg_catalog.generate_series(first_day::timestamp, through_day::timestamp, interval '1 day') d(day)
    cross join lateral pg_catalog.unnest(plan.dose_times) t(dose_time)
    cross join lateral (select (d.day::date + t.dose_time) at time zone plan.time_zone as instant) s
    where s.instant >= plan.schedule_from and s.instant <= cutoff and (
      plan.frequency = 'daily'
      or (plan.frequency = 'weekdays' and extract(isodow from d.day)::smallint = any(plan.weekdays))
      or (plan.frequency = 'interval' and (d.day::date - plan.start_date) % plan.interval_days = 0)
    )
    order by s.instant, ((s.instant at time zone plan.time_zone) = d.day::date + t.dose_time) desc, d.day, t.dose_time
  )
  insert into public.medication_doses
    (medication_id, local_date, local_time, scheduled_at, time_zone, name, dosage, instructions, status)
  select plan.id, s.local_date, s.local_time, s.instant, plan.time_zone, plan.name, plan.dosage, plan.instructions,
    case when s.instant + interval '2 hours' <= now() then 'missed' else 'pending' end
  from occurrences s
  where not exists (
    select from public.medication_doses d
    where d.medication_id = plan.id and d.scheduled_at = s.instant and d.status <> 'cancelled'
  )
  on conflict (medication_id, local_date, local_time) where status <> 'cancelled' do nothing;
$$;

create or replace function private.revise_medication_schedule() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  schedule_changed boolean;
  details_changed boolean;
begin
  if tg_op = 'INSERT' then
    new.schedule_from := ((now() at time zone new.time_zone)::date::timestamp at time zone new.time_zone);
    return new;
  end if;

  schedule_changed := (new.start_date, new.end_date, new.dose_times, new.time_zone, new.frequency, new.weekdays, new.interval_days, new.archived_at)
    is distinct from
    (old.start_date, old.end_date, old.dose_times, old.time_zone, old.frequency, old.weekdays, old.interval_days, old.archived_at);
  details_changed := (new.name, new.dosage, new.instructions, new.time_zone)
    is distinct from (old.name, old.dosage, old.instructions, old.time_zone);

  if old.archived_at is null and (schedule_changed or details_changed) then
    perform private.materialize_medication_doses(old,
      greatest(old.start_date, old.generated_through + 1, (old.schedule_from at time zone old.time_zone)::date),
      least(old.end_date, (now() at time zone old.time_zone)::date), now());
  end if;

  if schedule_changed then
    delete from public.medication_doses d
    where d.medication_id = old.id and d.scheduled_at > now() and d.status = 'pending'
      and not private.dose_matches_schedule(new, d)
      and not exists (select from public.dose_status_history h where h.dose_id = d.id);

    -- Retain explicit logs and their snapshots when a later dose is removed.
    with upcoming as (
      select d.id, not private.dose_matches_schedule(new, d) as superseded
      from public.medication_doses d
      where d.medication_id = old.id and d.scheduled_at > now() and d.status <> 'cancelled'
    )
    update public.medication_doses d
    set superseded = upcoming.superseded,
      status = case when d.status = 'pending' and upcoming.superseded then 'cancelled' else d.status end
    from upcoming where d.id = upcoming.id and d.superseded is distinct from upcoming.superseded;

    new.schedule_from := now();
    new.generated_through := null;
  end if;

  if details_changed then
    update public.medication_doses
    set name = new.name, dosage = new.dosage, instructions = new.instructions, time_zone = new.time_zone
    where medication_id = old.id and scheduled_at > now() and status = 'pending';
  end if;
  return new;
end;
$$;

create or replace function public.undo_dose(dose_id uuid, expected_status text, expected_acted_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare
  plan_id uuid;
  retired boolean;
begin
  -- Use the same lock order as schedule edits and dose generation.
  select m.id into plan_id
  from public.medications m join public.medication_doses d on d.medication_id = m.id
  where d.id = dose_id and private.can_access_profile(m.care_profile_id, true)
  for no key update of m;

  update public.medication_doses d set
    status = case when d.superseded then 'cancelled'
      when d.scheduled_at <= now() - interval '2 hours' then 'missed' else 'pending' end,
    acted_at = null, actor_id = null
  where d.id = dose_id and d.medication_id = plan_id and d.status in ('taken', 'skipped')
    and d.status = expected_status and d.acted_at = expected_acted_at
  returning d.superseded into retired;
  if not found then raise exception 'Dose log changed or is unavailable' using errcode = '42501'; end if;

  if retired then
    -- A valid dose can reuse the local date and time of a cancelled one.
    update public.medications set generated_through = null where id = plan_id and archived_at is null;
  end if;
end;
$$;

commit;

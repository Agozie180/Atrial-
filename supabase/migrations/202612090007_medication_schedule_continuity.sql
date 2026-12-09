begin;

create index medication_doses_plan_instant on public.medication_doses (medication_id, scheduled_at);

-- Repair pending duplicates produced by an earlier scheduler during a clock change.
with ranked as (
  select d.id, d.status, row_number() over (
    partition by d.medication_id, d.scheduled_at
    order by (d.status = 'pending'),
      ((d.scheduled_at at time zone d.time_zone) = d.local_date + d.local_time) desc,
      d.local_date, d.local_time
  ) as position
  from public.medication_doses d where d.scheduled_at > now()
)
delete from public.medication_doses d using ranked r
where r.id = d.id and r.position > 1 and r.status = 'pending';

create function private.materialize_medication_doses(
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
    -- When a skipped clock time coincides with another dose, keep the real wall time.
    order by s.instant, ((s.instant at time zone plan.time_zone) = d.day::date + t.dose_time) desc, d.day, t.dose_time
  )
  insert into public.medication_doses
    (medication_id, local_date, local_time, scheduled_at, time_zone, name, dosage, instructions, status)
  select plan.id, s.local_date, s.local_time, s.instant, plan.time_zone, plan.name, plan.dosage, plan.instructions,
    case when s.instant + interval '2 hours' <= now() then 'missed' else 'pending' end
  from occurrences s
  where not exists (
    select from public.medication_doses d where d.medication_id = plan.id and d.scheduled_at = s.instant
  )
  on conflict (medication_id, local_date, local_time) do nothing;
$$;
revoke all on function private.materialize_medication_doses(public.medications, date, date, timestamptz)
from public, anon, authenticated;

create or replace function private.reconcile_doses(profile_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  plan record;
  through_day date;
begin
  for plan in
    select m as medication, m.id, dates.first_day, dates.last_day
    from public.medications m
    cross join lateral (
      select greatest(m.start_date, m.generated_through + 1,
        (m.schedule_from at time zone m.time_zone)::date) as first_day,
        least(m.end_date, (now() at time zone m.time_zone)::date + 1) as last_day
    ) dates
    where m.archived_at is null and (profile_id is null or m.care_profile_id = profile_id)
      and dates.first_day <= dates.last_day
    order by m.id for no key update of m skip locked
  loop
    through_day := least(plan.last_day, plan.first_day + 89);
    perform private.materialize_medication_doses(plan.medication, plan.first_day, through_day, 'infinity');
    update public.medications set generated_through = through_day where id = plan.id;
  end loop;

  update public.medication_doses d set status = 'missed'
  where d.status = 'pending' and d.scheduled_at <= now() - interval '2 hours'
    and (profile_id is null or exists (
      select from public.medications m where m.id = d.medication_id and m.care_profile_id = profile_id
    ));
end;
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
    -- Fill any elapsed part of the old schedule before moving its cursor.
    perform private.materialize_medication_doses(old,
      greatest(old.start_date, old.generated_through + 1, (old.schedule_from at time zone old.time_zone)::date),
      least(old.end_date, (now() at time zone old.time_zone)::date), now());
  end if;

  if schedule_changed then
    delete from public.medication_doses d
    where d.medication_id = old.id and d.scheduled_at > now() and d.status = 'pending'
      and (
        new.archived_at is not null or d.local_date < new.start_date or d.local_date > new.end_date
        or not (d.local_time = any(new.dose_times))
        or (d.local_date + d.local_time) at time zone new.time_zone <> d.scheduled_at
        or (new.frequency = 'weekdays' and not (extract(isodow from d.local_date)::smallint = any(new.weekdays)))
        or (new.frequency = 'interval' and (d.local_date - new.start_date) % new.interval_days <> 0)
      );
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

commit;

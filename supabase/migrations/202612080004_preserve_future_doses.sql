begin;

create or replace function private.revise_medication_schedule() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.schedule_from := ((now() at time zone new.time_zone)::date::timestamp at time zone new.time_zone);
    return new;
  end if;

  if (new.start_date, new.end_date, new.dose_times, new.time_zone, new.frequency, new.weekdays, new.interval_days, new.archived_at)
    is distinct from
    (old.start_date, old.end_date, old.dose_times, old.time_zone, old.frequency, old.weekdays, old.interval_days, old.archived_at)
  then
    -- Keep any unchanged occurrence and its existing notifications attached.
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

  if (new.name, new.dosage, new.instructions, new.time_zone) is distinct from (old.name, old.dosage, old.instructions, old.time_zone) then
    update public.medication_doses
    set name = new.name, dosage = new.dosage, instructions = new.instructions, time_zone = new.time_zone
    where medication_id = old.id and scheduled_at > now() and status = 'pending';
  end if;
  return new;
end;
$$;

commit;

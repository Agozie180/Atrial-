begin;

create function private.reconcile_doses(profile_id uuid, through_at timestamptz) returns void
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
        least(m.end_date, greatest(
          (now() at time zone m.time_zone)::date + 1,
          ((through_at - interval '1 microsecond') at time zone m.time_zone)::date
        )) as last_day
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
revoke all on function private.reconcile_doses(uuid, timestamptz) from public, anon, authenticated;

-- The minute worker continues generating just the near-term schedule for each plan.
create or replace function private.reconcile_doses(profile_id uuid default null) returns void
language sql security definer set search_path = '' as $$
  select private.reconcile_doses(profile_id, null);
$$;

create function public.refresh_care_profile(profile_id uuid, upcoming_days integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  profile_zone text;
  through_at timestamptz;
begin
  select p.time_zone into profile_zone from public.care_profiles p
  where p.id = profile_id and private.can_access_profile(p.id);
  if not found then raise exception 'Care profile not available' using errcode = '42501'; end if;
  if upcoming_days is null or upcoming_days not between 0 and 7 then
    raise exception 'Select up to seven upcoming days' using errcode = '22023';
  end if;
  through_at := (((now() at time zone profile_zone)::date + upcoming_days + 1)::timestamp at time zone profile_zone);
  perform private.reconcile_doses(profile_id, through_at);
  if private.owns_profile(profile_id) then perform private.enqueue_reminders(profile_id); end if;
end;
$$;
revoke all on function public.refresh_care_profile(uuid, integer) from public, anon, authenticated;
grant execute on function public.refresh_care_profile(uuid, integer) to authenticated;

create or replace function public.refresh_care_profile(profile_id uuid) returns void
language sql security definer set search_path = '' as $$
  select public.refresh_care_profile(profile_id, 0);
$$;

commit;

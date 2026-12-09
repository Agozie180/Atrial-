begin;

alter table public.appointments add column status_changed_at timestamptz not null default now();
alter table public.medical_tests add column status_changed_at timestamptz not null default now();
update public.appointments set status_changed_at = coalesce(completed_at, created_at);
update public.medical_tests set status_changed_at = coalesce(completed_at, created_at);

create or replace function private.completed_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  if new.status = 'completed' then
    new.completed_at := coalesce(old.completed_at, now());
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;

create or replace view public.health_timeline with (security_invoker = true) as
  select a.id, a.care_profile_id, 'appointment'::text as kind, a.purpose as title,
    a.hospital as detail, a.status,
    case when a.status = 'scheduled' then a.scheduled_at else a.status_changed_at end as event_at, a.time_zone
  from public.appointments a where a.status <> 'scheduled' or a.scheduled_at <= now()
union all
  select t.id, t.care_profile_id, 'test', t.name, t.laboratory, t.status,
    case when t.status = 'scheduled' then t.scheduled_at else t.status_changed_at end, t.time_zone
  from public.medical_tests t where t.status <> 'scheduled' or t.scheduled_at <= now()
union all
  select d.id, m.care_profile_id, 'medication', d.name, d.dosage, d.status,
    coalesce(d.acted_at, d.scheduled_at), d.time_zone
  from public.medication_doses d join public.medications m on m.id = d.medication_id
  where d.status <> 'pending'
union all
  select r.id, r.care_profile_id, 'record', r.title, r.notes, r.category, r.happened_at, r.time_zone
  from public.health_records r;

create or replace function public.remove_caregiver(profile_id uuid, member_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  previous_email text;
begin
  perform 1 from public.care_profiles p
  where p.id = profile_id and (p.owner_id = (select auth.uid()) or (
    member_id = (select auth.uid()) and exists (
      select from public.caregiver_access a where a.care_profile_id = p.id and a.caregiver_id = member_id
    )
  )) for update;
  if not found then raise exception 'Care profile not available' using errcode = '42501'; end if;
  delete from public.caregiver_access where care_profile_id = profile_id and caregiver_id = member_id
  returning recipient_email into previous_email;
  if found then
    update public.caregiver_invites i set revoked_at = now()
    where i.care_profile_id = profile_id and i.accepted_at is null and i.revoked_at is null
      and (i.recipient_email = previous_email or i.recipient_email = (select lower(email) from auth.users where id = member_id));
  end if;
end;
$$;

create or replace function public.record_dose(dose_id uuid, outcome text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if outcome is null or outcome not in ('taken', 'skipped') then
    raise exception 'Select taken or skipped' using errcode = '22023';
  end if;
  update public.medication_doses d set status = outcome,
    acted_at = case when d.status = outcome then d.acted_at else now() end,
    actor_id = case when d.status = outcome then d.actor_id else (select auth.uid()) end
  from public.medications m
  where d.id = dose_id and m.id = d.medication_id and private.can_access_profile(m.care_profile_id, true)
    and d.local_date <= (now() at time zone d.time_zone)::date;
  if not found then raise exception 'Dose not available' using errcode = '42501'; end if;
end;
$$;

commit;

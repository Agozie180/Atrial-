begin;

create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create function private.valid_zone(zone text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from pg_catalog.pg_timezone_names where name = zone);
$$;

create table public.care_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null default 'dependant' check (kind in ('self', 'dependant')),
  name text not null check (length(btrim(name)) between 1 and 80),
  relationship text check (length(btrim(relationship)) between 1 and 60),
  time_zone text not null default 'UTC' check (length(time_zone) <= 80 and private.valid_zone(time_zone)),
  created_at timestamptz not null default now(),
  check ((kind = 'self') = (relationship is null))
);
create unique index one_self_profile on public.care_profiles (owner_id) where kind = 'self';
create index care_profiles_owner on public.care_profiles (owner_id);

create function private.create_self_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  zone text := new.raw_user_meta_data ->> 'time_zone';
begin
  insert into public.care_profiles (owner_id, kind, name, time_zone)
  values (new.id, 'self',
    left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), 'My health'), 80),
    case when length(zone) <= 80 and private.valid_zone(zone) then zone else 'UTC' end);
  return new;
end;
$$;
create trigger create_atrial_profile after insert on auth.users
for each row execute function private.create_self_profile();

insert into public.care_profiles (owner_id, kind, name)
select id, 'self', left(coalesce(nullif(btrim(raw_user_meta_data ->> 'display_name'), ''), 'My health'), 80)
from auth.users;

create table public.caregiver_invites (
  id uuid primary key default gen_random_uuid(),
  care_profile_id uuid not null references public.care_profiles on delete cascade,
  recipient_email text not null check (length(recipient_email) <= 254 and recipient_email = lower(btrim(recipient_email))),
  permission text not null check (permission in ('view', 'manage')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  revoked_at timestamptz
);
create unique index one_open_invite on public.caregiver_invites (care_profile_id, recipient_email)
where accepted_at is null and revoked_at is null;
create index caregiver_invites_email on public.caregiver_invites (recipient_email);

create table public.caregiver_access (
  care_profile_id uuid not null references public.care_profiles on delete cascade,
  caregiver_id uuid not null references auth.users on delete cascade,
  recipient_email text not null,
  permission text not null check (permission in ('view', 'manage')),
  granted_at timestamptz not null default now(),
  primary key (care_profile_id, caregiver_id)
);
create index caregiver_access_user on public.caregiver_access (caregiver_id);

create function private.owns_profile(profile_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from public.care_profiles p where p.id = profile_id and p.owner_id = (select auth.uid()));
$$;

create function private.can_access_profile(profile_id uuid, write_access boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.owns_profile(profile_id) or exists (
    select from public.caregiver_access a
    where a.care_profile_id = profile_id and a.caregiver_id = (select auth.uid())
      and (not write_access or a.permission = 'manage')
  );
$$;

create function private.verified_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(email) from auth.users
  where id = (select auth.uid()) and email_confirmed_at is not null;
$$;

create function public.invite_caregiver(profile_id uuid, email text, access_level text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  email_address text := lower(btrim(email));
  invite_id uuid;
begin
  -- Serialize changes to access for this profile with acceptance and revocation.
  perform 1 from public.care_profiles
  where id = profile_id and owner_id = (select auth.uid()) and kind = 'dependant' for update;
  if not found then raise exception 'Care profile not available' using errcode = '42501'; end if;
  if email_address is null or length(email_address) > 254 or email_address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or email_address = private.verified_email() or access_level not in ('view', 'manage') then
    raise exception 'Enter a different, valid email address and access level' using errcode = '22023';
  end if;
  if exists (select from public.caregiver_access a where a.care_profile_id = profile_id and a.recipient_email = email_address) then
    raise exception 'That caregiver already has access' using errcode = '23505';
  end if;
  insert into public.caregiver_invites (care_profile_id, recipient_email, permission)
  values (profile_id, email_address, access_level)
  on conflict (care_profile_id, recipient_email) where accepted_at is null and revoked_at is null
  do update set permission = excluded.permission, expires_at = now() + interval '7 days'
  returning id into invite_id;
  return invite_id;
end;
$$;

create function public.accept_caregiver_invite(invite_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  email_address text := private.verified_email();
  invitation public.caregiver_invites;
  profile_id uuid;
begin
  select i.care_profile_id into profile_id from public.caregiver_invites i
  where i.id = invite_id and i.recipient_email = email_address;
  perform 1 from public.care_profiles p
  where p.id = profile_id and p.kind = 'dependant' and p.owner_id <> (select auth.uid()) for update;
  if not found then raise exception 'Invitation not available' using errcode = '42501'; end if;
  update public.caregiver_invites i set accepted_at = now()
  where i.id = invite_id and i.recipient_email = email_address
    and i.expires_at > now() and i.accepted_at is null and i.revoked_at is null
  returning * into invitation;
  if not found then raise exception 'Invitation not available' using errcode = '42501'; end if;
  insert into public.caregiver_access (care_profile_id, caregiver_id, recipient_email, permission)
  values (profile_id, (select auth.uid()), email_address, invitation.permission)
  on conflict (care_profile_id, caregiver_id)
  do update set recipient_email = excluded.recipient_email, permission = excluded.permission, granted_at = now();
  return profile_id;
end;
$$;

create function public.revoke_caregiver_invite(invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.care_profiles p join public.caregiver_invites i on i.care_profile_id = p.id
  where i.id = invite_id and p.owner_id = (select auth.uid()) for update of p;
  if not found then raise exception 'Invitation not available' using errcode = '42501'; end if;
  update public.caregiver_invites set revoked_at = now()
  where id = invite_id and revoked_at is null and accepted_at is null;
end;
$$;

create function public.remove_caregiver(profile_id uuid, member_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.care_profiles
  where id = profile_id and (owner_id = (select auth.uid()) or member_id = (select auth.uid())) for update;
  if not found then raise exception 'Care profile not available' using errcode = '42501'; end if;
  delete from public.caregiver_access where care_profile_id = profile_id and caregiver_id = member_id;
end;
$$;

create table public.medications (
  id uuid primary key default gen_random_uuid(),
  care_profile_id uuid not null references public.care_profiles on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  dosage text not null check (length(btrim(dosage)) between 1 and 100),
  instructions text check (length(instructions) <= 1000),
  frequency text not null default 'daily' check (frequency in ('daily', 'weekdays', 'interval')),
  interval_days smallint not null default 1 check (interval_days between 1 and 365),
  weekdays smallint[] not null default '{}' check (
    array_position(weekdays, null) is null and weekdays <@ array[1,2,3,4,5,6,7]::smallint[]),
  start_date date not null,
  end_date date check (end_date >= start_date),
  dose_times time(0)[] not null check (
    cardinality(dose_times) between 1 and 12 and array_position(dose_times, null) is null
    and not (time '24:00' = any(dose_times))),
  time_zone text not null check (length(time_zone) <= 80 and private.valid_zone(time_zone)),
  reminder_minutes smallint check (reminder_minutes between 0 and 180),
  refill_date date,
  refill_at timestamptz generated always as ((refill_date + time '09:00') at time zone time_zone) stored,
  schedule_from timestamptz not null default '-infinity',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  check ((frequency = 'weekdays') = (cardinality(weekdays) > 0)),
  check (frequency = 'interval' or interval_days = 1)
);
create index medications_profile on public.medications (care_profile_id);
create index medications_refill on public.medications (refill_at) where archived_at is null and refill_at is not null;

create table public.medication_doses (
  id uuid primary key default gen_random_uuid(),
  medication_id uuid not null references public.medications on delete cascade,
  local_date date not null,
  local_time time(0) not null,
  scheduled_at timestamptz not null,
  time_zone text not null,
  name text not null,
  dosage text not null,
  instructions text,
  status text not null default 'pending' check (status in ('pending', 'taken', 'skipped', 'missed')),
  acted_at timestamptz,
  actor_id uuid references auth.users on delete set null,
  unique (medication_id, local_date, local_time),
  check ((status in ('taken', 'skipped')) = (acted_at is not null))
);
create index pending_doses_at on public.medication_doses (scheduled_at) where status = 'pending';

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  care_profile_id uuid not null references public.care_profiles on delete cascade,
  purpose text not null check (length(btrim(purpose)) between 1 and 120),
  hospital text not null check (length(btrim(hospital)) between 1 and 120),
  doctor text check (length(btrim(doctor)) between 1 and 120),
  address text check (length(address) <= 240),
  notes text check (length(notes) <= 2000),
  scheduled_at timestamptz not null,
  time_zone text not null check (length(time_zone) <= 80 and private.valid_zone(time_zone)),
  reminder_minutes integer check (reminder_minutes between 0 and 10080),
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled')),
  completed_at timestamptz,
  follow_up_to uuid check (follow_up_to <> id),
  created_at timestamptz not null default now(),
  unique (care_profile_id, id),
  foreign key (care_profile_id, follow_up_to) references public.appointments (care_profile_id, id) on delete cascade
);
create index appointments_profile_date on public.appointments (care_profile_id, scheduled_at);
create index appointments_due on public.appointments (scheduled_at)
where status = 'scheduled' and reminder_minutes is not null;

create table public.medical_tests (
  id uuid primary key default gen_random_uuid(),
  care_profile_id uuid not null references public.care_profiles on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  laboratory text not null check (length(btrim(laboratory)) between 1 and 120),
  notes text check (length(notes) <= 2000),
  result_notes text check (length(result_notes) <= 2000),
  scheduled_at timestamptz not null,
  time_zone text not null check (length(time_zone) <= 80 and private.valid_zone(time_zone)),
  reminder_minutes integer check (reminder_minutes between 0 and 10080),
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled')),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index medical_tests_profile_date on public.medical_tests (care_profile_id, scheduled_at);
create index medical_tests_due on public.medical_tests (scheduled_at)
where status = 'scheduled' and reminder_minutes is not null;

create function private.completed_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'completed' then
    new.completed_at := coalesce(old.completed_at, now());
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;
create trigger stamp_appointment_completion before update of status on public.appointments
for each row execute function private.completed_stamp();
create trigger stamp_test_completion before update of status on public.medical_tests
for each row execute function private.completed_stamp();

create table public.health_records (
  id uuid primary key default gen_random_uuid(),
  care_profile_id uuid not null references public.care_profiles on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 120),
  category text not null check (category in ('note', 'symptom', 'diagnosis', 'procedure', 'other')),
  notes text not null check (length(btrim(notes)) between 1 and 4000),
  happened_at timestamptz not null,
  time_zone text not null check (length(time_zone) <= 80 and private.valid_zone(time_zone)),
  created_at timestamptz not null default now()
);
create index health_records_profile_date on public.health_records (care_profile_id, happened_at desc);

create table public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  target_usd numeric(12,2) not null check (target_usd > 0 and target_usd <= 9999999999.99),
  target_date date,
  created_at timestamptz not null default now()
);
create index savings_goals_user on public.savings_goals (user_id, created_at);

create view public.health_timeline with (security_invoker = true) as
  select a.id, a.care_profile_id, 'appointment'::text as kind, a.purpose as title,
    a.hospital as detail, a.status, coalesce(a.completed_at, a.scheduled_at) as event_at, a.time_zone
  from public.appointments a where a.status <> 'scheduled' or a.scheduled_at <= now()
union all
  select t.id, t.care_profile_id, 'test', t.name, t.laboratory, t.status,
    coalesce(t.completed_at, t.scheduled_at), t.time_zone
  from public.medical_tests t where t.status <> 'scheduled' or t.scheduled_at <= now()
union all
  select d.id, m.care_profile_id, 'medication', d.name, d.dosage, d.status,
    coalesce(d.acted_at, d.scheduled_at), d.time_zone
  from public.medication_doses d join public.medications m on m.id = d.medication_id
  where d.status <> 'pending'
union all
  select r.id, r.care_profile_id, 'record', r.title, r.notes, r.category, r.happened_at, r.time_zone
  from public.health_records r;

alter table public.care_profiles enable row level security;
alter table public.caregiver_invites enable row level security;
alter table public.caregiver_access enable row level security;
alter table public.medications enable row level security;
alter table public.medication_doses enable row level security;
alter table public.appointments enable row level security;
alter table public.medical_tests enable row level security;
alter table public.health_records enable row level security;
alter table public.savings_goals enable row level security;

create policy view_profile on public.care_profiles for select to authenticated using (private.can_access_profile(id));
create policy create_dependant on public.care_profiles for insert to authenticated
with check (owner_id = (select auth.uid()) and kind = 'dependant');
create policy update_own_profile on public.care_profiles for update to authenticated using (owner_id = (select auth.uid()));
create policy view_invitation on public.caregiver_invites for select to authenticated using (
  private.owns_profile(care_profile_id) or (
    recipient_email = (select private.verified_email()) and accepted_at is null and revoked_at is null and expires_at > now()
  )
);
create policy view_access on public.caregiver_access for select to authenticated
using (private.owns_profile(care_profile_id) or caregiver_id = (select auth.uid()));

create policy view_medications on public.medications for select to authenticated using (private.can_access_profile(care_profile_id));
create policy create_medication on public.medications for insert to authenticated with check (private.can_access_profile(care_profile_id, true));
create policy update_medication on public.medications for update to authenticated using (private.can_access_profile(care_profile_id, true));
create policy view_doses on public.medication_doses for select to authenticated using (exists (
  select from public.medications m where m.id = medication_id
));
create policy view_appointments on public.appointments for select to authenticated using (private.can_access_profile(care_profile_id));
create policy create_appointment on public.appointments for insert to authenticated with check (private.can_access_profile(care_profile_id, true));
create policy update_appointment on public.appointments for update to authenticated using (private.can_access_profile(care_profile_id, true));
create policy view_tests on public.medical_tests for select to authenticated using (private.can_access_profile(care_profile_id));
create policy create_test on public.medical_tests for insert to authenticated with check (private.can_access_profile(care_profile_id, true));
create policy update_test on public.medical_tests for update to authenticated using (private.can_access_profile(care_profile_id, true));
create policy view_records on public.health_records for select to authenticated using (private.can_access_profile(care_profile_id));
create policy create_record on public.health_records for insert to authenticated with check (private.can_access_profile(care_profile_id, true));
create policy update_record on public.health_records for update to authenticated using (private.can_access_profile(care_profile_id, true));
create policy delete_record on public.health_records for delete to authenticated using (private.can_access_profile(care_profile_id, true));
create policy manage_own_goals on public.savings_goals for all to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.care_profiles, public.caregiver_invites, public.caregiver_access, public.medications,
  public.medication_doses, public.appointments, public.medical_tests, public.health_records,
  public.savings_goals, public.health_timeline from public, anon, authenticated;
grant select on public.care_profiles, public.caregiver_invites, public.caregiver_access, public.medications,
  public.medication_doses, public.appointments, public.medical_tests, public.health_records,
  public.savings_goals, public.health_timeline to authenticated;
grant insert (name, relationship, time_zone), update (name, relationship, time_zone) on public.care_profiles to authenticated;
grant insert (care_profile_id, name, dosage, instructions, frequency, interval_days, weekdays, start_date,
  end_date, dose_times, time_zone, reminder_minutes, refill_date),
  update (name, dosage, instructions, frequency, interval_days, weekdays, start_date,
  end_date, dose_times, time_zone, reminder_minutes, refill_date, archived_at)
  on public.medications to authenticated;
grant insert (care_profile_id, purpose, hospital, doctor, address, notes, scheduled_at, time_zone, reminder_minutes, follow_up_to),
  update (purpose, hospital, doctor, address, notes, scheduled_at, time_zone, reminder_minutes, status)
  on public.appointments to authenticated;
grant insert (care_profile_id, name, laboratory, notes, scheduled_at, time_zone, reminder_minutes),
  update (name, laboratory, notes, result_notes, scheduled_at, time_zone, reminder_minutes, status)
  on public.medical_tests to authenticated;
grant insert (care_profile_id, title, category, notes, happened_at, time_zone),
  update (title, category, notes, happened_at, time_zone), delete on public.health_records to authenticated;
grant insert (name, target_usd, target_date), update (name, target_usd, target_date), delete
  on public.savings_goals to authenticated;

revoke all on function public.invite_caregiver(uuid, text, text), public.accept_caregiver_invite(uuid),
  public.revoke_caregiver_invite(uuid), public.remove_caregiver(uuid, uuid) from public, anon, authenticated;
grant execute on function public.invite_caregiver(uuid, text, text), public.accept_caregiver_invite(uuid),
  public.revoke_caregiver_invite(uuid), public.remove_caregiver(uuid, uuid) to authenticated;

commit;

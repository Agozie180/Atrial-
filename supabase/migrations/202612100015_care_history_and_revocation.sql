begin;

alter table public.caregiver_access add column invite_id uuid references public.caregiver_invites on delete set null;
update public.caregiver_access a set invite_id = (
  select i.id from public.caregiver_invites i
  where i.care_profile_id = a.care_profile_id and i.recipient_email = a.recipient_email
    and i.accepted_at = a.granted_at and i.revoked_at is null
  order by i.id limit 1
);

create or replace function public.accept_caregiver_invite(invite_id uuid) returns uuid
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
  update public.caregiver_invites i set accepted_at = clock_timestamp()
  where i.id = invite_id and i.recipient_email = email_address
    and i.expires_at > clock_timestamp() and i.accepted_at is null and i.revoked_at is null
  returning * into invitation;
  if not found then raise exception 'Invitation not available' using errcode = '42501'; end if;
  insert into public.caregiver_access (care_profile_id, caregiver_id, recipient_email, permission, invite_id, granted_at)
  values (profile_id, (select auth.uid()), email_address, invitation.permission, invitation.id, invitation.accepted_at)
  on conflict (care_profile_id, caregiver_id) do update set
    recipient_email = excluded.recipient_email, permission = excluded.permission,
    granted_at = excluded.granted_at, invite_id = excluded.invite_id;
  return profile_id;
end;
$$;

create or replace function public.revoke_caregiver_invite(invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.care_profiles p join public.caregiver_invites i on i.care_profile_id = p.id
  where i.id = invite_id and p.owner_id = (select auth.uid()) for update of p;
  if not found then raise exception 'Invitation not available' using errcode = '42501'; end if;
  delete from public.caregiver_access a where a.invite_id = revoke_caregiver_invite.invite_id;
  update public.caregiver_invites set revoked_at = clock_timestamp() where id = invite_id and revoked_at is null;
end;
$$;

create or replace function public.remove_caregiver(profile_id uuid, member_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  membership public.caregiver_access;
begin
  perform 1 from public.care_profiles p
  where p.id = profile_id and (p.owner_id = (select auth.uid()) or (
    member_id = (select auth.uid()) and exists (
      select from public.caregiver_access a where a.care_profile_id = p.id and a.caregiver_id = member_id
    )
  )) for update;
  if not found then raise exception 'Care profile not available' using errcode = '42501'; end if;
  delete from public.caregiver_access where care_profile_id = profile_id and caregiver_id = member_id
  returning * into membership;
  if found then
    update public.caregiver_invites i set revoked_at = clock_timestamp()
    where i.care_profile_id = profile_id and i.revoked_at is null and (
      i.id = membership.invite_id or (i.accepted_at is null and (
        i.recipient_email = membership.recipient_email or i.recipient_email = (select lower(email) from auth.users where id = member_id)
      ))
    );
  end if;
end;
$$;

create index caregiver_access_invite on public.caregiver_access (invite_id) where invite_id is not null;

create table public.dose_status_history (
  id bigint generated always as identity primary key,
  dose_id uuid not null references public.medication_doses on delete cascade,
  from_status text not null check (from_status in ('pending', 'missed', 'taken', 'skipped')),
  to_status text not null check (to_status in ('pending', 'missed', 'taken', 'skipped')),
  actor_id uuid references auth.users on delete set null,
  changed_at timestamptz not null default clock_timestamp()
);
create index dose_history_dose on public.dose_status_history (dose_id, id);
alter table public.dose_status_history enable row level security;
revoke all on public.dose_status_history from public, anon, authenticated;
grant select on public.dose_status_history to authenticated;
create policy view_dose_status_history on public.dose_status_history for select to authenticated
using (exists (select from public.medication_doses d where d.id = dose_id));

create function private.audit_dose_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.dose_status_history (dose_id, from_status, to_status, actor_id)
  values (new.id, old.status, new.status,
    case when old.status = 'pending' and new.status = 'missed' then null else (select auth.uid()) end);
  return new;
end;
$$;
revoke all on function private.audit_dose_status() from public, anon, authenticated;
create trigger audit_dose_status after update of status on public.medication_doses
for each row when (old.status is distinct from new.status) execute function private.audit_dose_status();

create or replace function public.record_dose(dose_id uuid, outcome text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  dose public.medication_doses;
begin
  if outcome is null or outcome not in ('taken', 'skipped') then
    raise exception 'Select taken or skipped' using errcode = '22023';
  end if;
  select d.* into dose from public.medication_doses d join public.medications m on m.id = d.medication_id
  where d.id = dose_id and private.can_access_profile(m.care_profile_id, true)
    and d.local_date <= (now() at time zone d.time_zone)::date for update of d;
  if not found then raise exception 'Dose not available' using errcode = '42501'; end if;
  if dose.status = outcome then return; end if;
  if dose.status not in ('pending', 'missed') then
    raise exception 'Undo the previous dose log to make a correction' using errcode = '22023';
  end if;
  update public.medication_doses set status = outcome, acted_at = clock_timestamp(), actor_id = (select auth.uid())
  where id = dose.id;
end;
$$;

create function public.undo_dose(dose_id uuid, expected_status text, expected_acted_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.medication_doses d set
    status = case when d.scheduled_at <= now() - interval '2 hours' then 'missed' else 'pending' end,
    acted_at = null, actor_id = null
  from public.medications m where d.id = dose_id and m.id = d.medication_id
    and private.can_access_profile(m.care_profile_id, true)
    and d.status in ('taken', 'skipped') and d.status = expected_status and d.acted_at = expected_acted_at;
  if not found then raise exception 'Dose log changed or is unavailable' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.undo_dose(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.undo_dose(uuid, text, timestamptz) to authenticated;

commit;

begin;

-- Old bearer links have no recorded intended recipient. Retain their history and revoke their grants.
delete from public.caregiver_access a
using public.caregiver_invites i
where a.invite_id = i.id and i.recipient_email is null;

update public.caregiver_invites
set revoked_at = clock_timestamp()
where recipient_email is null and revoked_at is null;

alter table public.caregiver_invites add constraint active_invite_requires_recipient
  check (recipient_email is not null or revoked_at is not null);

create or replace function private.can_access_profile(profile_id uuid, write_access boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.owns_profile(profile_id) or exists (
    select from public.caregiver_access a
    where a.care_profile_id = profile_id and a.caregiver_id = (select auth.uid())
      and a.recipient_email = (select private.verified_email())
      and (not write_access or a.permission = 'manage')
  );
$$;

alter policy view_access on public.caregiver_access using (
  private.owns_profile(care_profile_id) or (
    caregiver_id = (select auth.uid()) and recipient_email = (select private.verified_email())
  )
);

create or replace function public.invite_caregiver(profile_id uuid, email text, access_level text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  email_address text := nullif(lower(btrim(email)), '');
  invite_id uuid;
begin
  perform 1 from public.care_profiles
  where id = profile_id and owner_id = (select auth.uid()) and kind = 'dependant' for update;
  if not found then raise exception 'Care profile not available' using errcode = '42501'; end if;
  if access_level is null or access_level not in ('view', 'manage') or email_address is null
    or length(email_address) > 254 or email_address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or email_address like '%@accounts.atrial.invalid' or email_address = private.verified_email() then
    raise exception 'Enter a valid recipient email address different from your own' using errcode = '22023';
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

create or replace function public.caregiver_invite_permission(invite_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select i.permission
  from public.caregiver_invites i
  join public.care_profiles p on p.id = i.care_profile_id
  where i.id = invite_id and p.kind = 'dependant' and p.owner_id <> (select auth.uid())
    and i.recipient_email = (select private.verified_email())
    and i.accepted_at is null and i.revoked_at is null and i.expires_at > now();
$$;

create or replace function public.accept_caregiver_invite(invite_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
  invitation public.caregiver_invites;
  profile_id uuid;
begin
  select i.care_profile_id into profile_id from public.caregiver_invites i
  where i.id = invite_id and i.recipient_email = private.verified_email()
    and i.expires_at > clock_timestamp() and i.accepted_at is null and i.revoked_at is null;
  perform 1 from public.care_profiles p
  where p.id = profile_id and p.kind = 'dependant' and p.owner_id <> caller_id for update;
  if not found then raise exception 'Invitation not available' using errcode = '42501'; end if;
  update public.caregiver_invites i set accepted_at = clock_timestamp()
  where i.id = invite_id and i.recipient_email = private.verified_email()
    and i.expires_at > clock_timestamp() and i.accepted_at is null and i.revoked_at is null
  returning * into invitation;
  if not found then raise exception 'Invitation not available' using errcode = '42501'; end if;
  insert into public.caregiver_access (care_profile_id, caregiver_id, recipient_email, permission, invite_id, granted_at)
  values (profile_id, caller_id, invitation.recipient_email, invitation.permission, invitation.id, invitation.accepted_at)
  on conflict (care_profile_id, caregiver_id) do update set
    recipient_email = excluded.recipient_email, permission = excluded.permission,
    granted_at = excluded.granted_at, invite_id = excluded.invite_id;
  return profile_id;
end;
$$;

commit;

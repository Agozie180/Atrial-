begin;

-- A null recipient means the owner chose a single-use link instead of an email-restricted invitation.
alter table public.caregiver_invites alter column recipient_email drop not null;

create or replace function public.invite_caregiver(profile_id uuid, email text, access_level text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  email_address text := nullif(lower(btrim(email)), '');
  invite_id uuid;
begin
  perform 1 from public.care_profiles
  where id = profile_id and owner_id = (select auth.uid()) and kind = 'dependant' for update;
  if not found then raise exception 'Care profile not available' using errcode = '42501'; end if;
  if access_level is null or access_level not in ('view', 'manage') or (email_address is not null and (
    length(email_address) > 254 or email_address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or email_address = private.verified_email()
  )) then
    raise exception 'Enter a valid email address different from your own, or leave it blank for a shareable link' using errcode = '22023';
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

-- RLS still hides shareable links from everyone but the owner on list reads.
-- The holder of a specific link can see its offered permission before accepting.
create function public.caregiver_invite_permission(invite_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select i.permission
  from public.caregiver_invites i
  join public.care_profiles p on p.id = i.care_profile_id
  cross join (select private.verified_email() as email, auth.uid() as user_id) caller
  where i.id = invite_id and p.kind = 'dependant' and p.owner_id <> caller.user_id
    and caller.email is not null and (i.recipient_email is null or i.recipient_email = caller.email)
    and i.accepted_at is null and i.revoked_at is null and i.expires_at > now();
$$;

revoke all on function public.caregiver_invite_permission(uuid) from public, anon, authenticated;
grant execute on function public.caregiver_invite_permission(uuid) to authenticated;

create or replace function public.accept_caregiver_invite(invite_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
  email_address text := private.verified_email();
  invitation public.caregiver_invites;
  profile_id uuid;
begin
  select i.care_profile_id into profile_id from public.caregiver_invites i
  where i.id = invite_id and email_address is not null and (i.recipient_email is null or i.recipient_email = email_address)
    and i.expires_at > clock_timestamp() and i.accepted_at is null and i.revoked_at is null;
  perform 1 from public.care_profiles p
  where p.id = profile_id and p.kind = 'dependant' and p.owner_id <> caller_id for update;
  if not found then raise exception 'Invitation not available' using errcode = '42501'; end if;
  update public.caregiver_invites i set accepted_at = clock_timestamp()
  where i.id = invite_id and (i.recipient_email is null or i.recipient_email = email_address)
    and i.expires_at > clock_timestamp() and i.accepted_at is null and i.revoked_at is null
  returning * into invitation;
  if not found then raise exception 'Invitation not available' using errcode = '42501'; end if;
  if invitation.recipient_email is null and exists (
    select from public.caregiver_access a where a.care_profile_id = profile_id and a.caregiver_id = caller_id
  ) then
    raise exception 'You already have access to this profile' using errcode = '23505';
  end if;
  insert into public.caregiver_access (care_profile_id, caregiver_id, recipient_email, permission, invite_id, granted_at)
  values (profile_id, caller_id, email_address, invitation.permission, invitation.id, invitation.accepted_at)
  on conflict (care_profile_id, caregiver_id) do update set
    recipient_email = excluded.recipient_email, permission = excluded.permission,
    granted_at = excluded.granted_at, invite_id = excluded.invite_id;
  return profile_id;
end;
$$;

commit;

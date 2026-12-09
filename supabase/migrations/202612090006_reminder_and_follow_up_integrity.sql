begin;

create index appointments_follow_up on public.appointments (care_profile_id, follow_up_to)
where follow_up_to is not null;

create function private.check_follow_up() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  parent public.appointments;
begin
  if (select auth.uid()) is not null and not private.can_access_profile(new.care_profile_id, true) then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if (new.scheduled_at, new.follow_up_to) is not distinct from (old.scheduled_at, old.follow_up_to) then
      if new.status is distinct from old.status then
        perform 1 from public.care_profiles p where p.id = new.care_profile_id for no key update;
      end if;
      return new;
    end if;
  elsif new.follow_up_to is null then
    return new;
  end if;

  -- Serialize follow-up creation with edits to either appointment.
  perform 1 from public.care_profiles p where p.id = new.care_profile_id for no key update;
  if new.follow_up_to is not null then
    select * into parent from public.appointments a
    where a.care_profile_id = new.care_profile_id and a.id = new.follow_up_to;
    if found then
      if tg_op = 'INSERT' and parent.status = 'cancelled' then
        raise exception 'That appointment is unavailable for follow-up.' using errcode = '23514', constraint = 'active_follow_up_parent';
      end if;
      if parent.scheduled_at >= new.scheduled_at then
        raise exception 'Schedule the follow-up after the original appointment.' using errcode = '23514', constraint = 'follow_up_chronology';
      end if;
    end if;
  end if;
  if tg_op = 'UPDATE' and exists (
    select from public.appointments a
    where a.care_profile_id = new.care_profile_id and a.follow_up_to = new.id and a.scheduled_at <= new.scheduled_at
  ) then
    raise exception 'Schedule the original appointment before its follow-up visits.' using errcode = '23514', constraint = 'follow_up_chronology';
  end if;
  return new;
end;
$$;
revoke all on function private.check_follow_up() from public, anon, authenticated;

create trigger check_appointment_follow_up before insert or update of scheduled_at, follow_up_to, status on public.appointments
for each row execute function private.check_follow_up();

create or replace function public.revoke_caregiver_invite(invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.care_profiles p join public.caregiver_invites i on i.care_profile_id = p.id
  where i.id = invite_id and p.owner_id = (select auth.uid()) for update of p;
  if not found then raise exception 'Invitation not available' using errcode = '42501'; end if;
  update public.caregiver_invites set revoked_at = coalesce(revoked_at, now())
  where id = invite_id and accepted_at is null;
  if not found then raise exception 'Invitation has already been accepted' using errcode = '22023'; end if;
end;
$$;

-- An inbox item follows its current source. Settled events can still be opened,
-- while a queued push is sent only for a reminder that still needs attention.
create function private.reminder_source(
  reminder_kind text, source uuid, profile uuid, reference_time timestamptz
) returns table (due_at timestamptz, actionable boolean)
language sql stable set search_path = '' as $$
  select d.scheduled_at - make_interval(mins => m.reminder_minutes), d.status = 'pending'
  from public.medication_doses d join public.medications m on m.id = d.medication_id
  where reminder_kind = 'dose' and d.id = source and m.care_profile_id = profile
    and d.scheduled_at = reference_time and m.reminder_minutes is not null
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
revoke all on function private.reminder_source(text, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function private.reminder_source(text, uuid, uuid, timestamptz) to authenticated;

alter policy private_notifications on public.notifications using (
  user_id = (select auth.uid()) and exists (
    select from private.reminder_source(kind, source_id, care_profile_id, reference_at) s where s.due_at <= now()
  )
);
alter policy read_notifications on public.notifications using (
  user_id = (select auth.uid()) and exists (
    select from private.reminder_source(kind, source_id, care_profile_id, reference_at) s where s.due_at <= now()
  )
);

create or replace function private.enqueue_reminders(profile_id uuid default null) returns void
language sql security definer set search_path = '' as $$
  with candidates(care_profile_id, kind, source_id, event_key, title, body, reference_at, scheduled_for, expires_at) as (
    select m.care_profile_id, 'dose', d.id,
      'dose:' || m.id || ':' || extract(epoch from d.scheduled_at) || ':' || d.local_time,
      'Medication reminder', d.name || ' · ' || d.dosage, d.scheduled_at,
      d.scheduled_at - make_interval(mins => m.reminder_minutes), d.scheduled_at + interval '2 hours'
    from public.medication_doses d join public.medications m on m.id = d.medication_id
    where d.status = 'pending' and d.scheduled_at > now() - interval '2 hours'
      and d.scheduled_at <= now() + interval '3 hours' and m.archived_at is null and m.reminder_minutes is not null
      and (profile_id is null or m.care_profile_id = profile_id)
    union all
    select a.care_profile_id, 'appointment', a.id, 'appointment:' || a.id || ':' || extract(epoch from a.scheduled_at),
      'Appointment reminder', a.purpose || ' · ' || a.hospital, a.scheduled_at,
      a.scheduled_at - make_interval(mins => a.reminder_minutes),
      greatest(a.scheduled_at, a.scheduled_at - make_interval(mins => a.reminder_minutes) + interval '15 minutes')
    from public.appointments a
    where a.status = 'scheduled' and a.reminder_minutes is not null
      and a.scheduled_at > now() - interval '15 minutes' and a.scheduled_at <= now() + interval '7 days'
      and (profile_id is null or a.care_profile_id = profile_id)
    union all
    select t.care_profile_id, 'test', t.id, 'test:' || t.id || ':' || extract(epoch from t.scheduled_at),
      'Medical test reminder', t.name || ' · ' || t.laboratory, t.scheduled_at,
      t.scheduled_at - make_interval(mins => t.reminder_minutes),
      greatest(t.scheduled_at, t.scheduled_at - make_interval(mins => t.reminder_minutes) + interval '15 minutes')
    from public.medical_tests t
    where t.status = 'scheduled' and t.reminder_minutes is not null
      and t.scheduled_at > now() - interval '15 minutes' and t.scheduled_at <= now() + interval '7 days'
      and (profile_id is null or t.care_profile_id = profile_id)
    union all
    select m.care_profile_id, 'refill', m.id, 'refill:' || m.id || ':' || m.refill_date,
      'Medication refill reminder', m.name, m.refill_at, m.refill_at, m.refill_at + interval '24 hours'
    from public.medications m
    where m.archived_at is null and m.refill_at > now() - interval '24 hours' and m.refill_at <= now()
      and (profile_id is null or m.care_profile_id = profile_id)
  ), upserted as (
    insert into public.notifications as n
      (user_id, care_profile_id, kind, source_id, event_key, title, body, reference_at, scheduled_for, expires_at)
    select p.owner_id, c.care_profile_id, c.kind, c.source_id, c.event_key,
      c.title, p.name || ' · ' || c.body, c.reference_at, c.scheduled_for, c.expires_at
    from candidates c join public.care_profiles p on p.id = c.care_profile_id
    where c.scheduled_for <= now() and c.expires_at > now()
    order by p.owner_id, c.event_key
    on conflict (user_id, event_key) do update set source_id = excluded.source_id, body = excluded.body,
      reference_at = excluded.reference_at, scheduled_for = excluded.scheduled_for, expires_at = excluded.expires_at
    where (n.source_id, n.body, n.reference_at, n.scheduled_for, n.expires_at)
      is distinct from (excluded.source_id, excluded.body, excluded.reference_at, excluded.scheduled_for, excluded.expires_at)
    returning id, user_id, read_at
  )
  insert into public.push_deliveries (notification_id, subscription_id)
  select n.id, s.id from upserted n join public.push_subscriptions s on s.user_id = n.user_id
  where n.read_at is null and (s.expiration_time is null or s.expiration_time > now())
  on conflict (notification_id, subscription_id) do nothing;
$$;

create or replace function public.claim_push_deliveries(batch_size integer)
returns table (delivery_id uuid, lease uuid, notification_id uuid, endpoint text, p256dh text, auth_key text, ttl integer)
language sql security definer set search_path = '' as $$
  with ready as (
    select d.id from public.push_deliveries d
    join public.notifications n on n.id = d.notification_id
    join public.push_subscriptions s on s.id = d.subscription_id and s.user_id = n.user_id
    where d.sent_at is null and d.abandoned_at is null and d.next_attempt_at <= now()
      and (d.lease_until is null or d.lease_until <= now()) and d.attempts < 4 and n.expires_at > now()
      and n.read_at is null and (s.expiration_time is null or s.expiration_time > now())
      and exists (
        select from private.reminder_source(n.kind, n.source_id, n.care_profile_id, n.reference_at) e
        where e.due_at <= now() and e.actionable
      )
    order by d.next_attempt_at, d.id
    limit least(greatest(coalesce(batch_size, 1), 1), 50)
    for update of d skip locked
  ), claimed as (
    update public.push_deliveries d
    set lease_token = gen_random_uuid(), lease_until = now() + interval '60 seconds', attempts = d.attempts + 1
    from ready where d.id = ready.id
    returning d.id, d.lease_token, d.notification_id, d.subscription_id
  )
  select c.id, c.lease_token, c.notification_id, s.endpoint, s.p256dh, s.auth_key,
    greatest(1, least(3600, floor(extract(epoch from (n.expires_at - now())))::integer))
  from claimed c join public.push_subscriptions s on s.id = c.subscription_id
  join public.notifications n on n.id = c.notification_id;
$$;

commit;

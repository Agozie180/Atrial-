begin;

alter table public.medications add column generated_through date;

create function private.revise_medication_schedule() returns trigger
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
    delete from public.medication_doses
    where medication_id = old.id and scheduled_at > now() and status = 'pending';
    new.schedule_from := now();
    new.generated_through := null;
  elsif (new.name, new.dosage, new.instructions) is distinct from (old.name, old.dosage, old.instructions) then
    update public.medication_doses set name = new.name, dosage = new.dosage, instructions = new.instructions
    where medication_id = old.id and scheduled_at > now() and status = 'pending';
  end if;
  return new;
end;
$$;
create trigger revise_medication_schedule
before insert or update of start_date, end_date, dose_times, time_zone, frequency, weekdays, interval_days,
  archived_at, name, dosage, instructions on public.medications
for each row execute function private.revise_medication_schedule();

create function private.reconcile_doses(profile_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  plan record;
  through_day date;
begin
  for plan in
    select m.*,
      greatest(m.start_date, coalesce(m.generated_through + 1, m.start_date),
        (m.schedule_from at time zone m.time_zone)::date) as first_day,
      least(coalesce(m.end_date, 'infinity'::date), (now() at time zone m.time_zone)::date + 1) as last_day
    from public.medications m
    where m.archived_at is null and (profile_id is null or m.care_profile_id = profile_id)
      and greatest(m.start_date, coalesce(m.generated_through + 1, m.start_date),
        (m.schedule_from at time zone m.time_zone)::date)
        <= least(coalesce(m.end_date, 'infinity'::date), (now() at time zone m.time_zone)::date + 1)
    order by m.id for no key update skip locked
  loop
    -- Keep catch-up work bounded per tick while retaining the cursor through outages.
    through_day := least(plan.last_day, plan.first_day + 89);
    insert into public.medication_doses (medication_id, local_date, local_time, scheduled_at, time_zone, name, dosage, instructions, status)
    select plan.id, d.day::date, t.dose_time, s.instant, plan.time_zone, plan.name, plan.dosage, plan.instructions,
      case when s.instant + interval '2 hours' <= now() then 'missed' else 'pending' end
    from pg_catalog.generate_series(plan.first_day::timestamp, through_day::timestamp, interval '1 day') d(day)
    cross join lateral pg_catalog.unnest(plan.dose_times) t(dose_time)
    cross join lateral (select (d.day::date + t.dose_time) at time zone plan.time_zone as instant) s
    where s.instant >= plan.schedule_from and (
      plan.frequency = 'daily'
      or (plan.frequency = 'weekdays' and extract(isodow from d.day)::smallint = any(plan.weekdays))
      or (plan.frequency = 'interval' and (d.day::date - plan.start_date) % plan.interval_days = 0)
    )
    on conflict (medication_id, local_date, local_time) do nothing;
    update public.medications set generated_through = through_day where id = plan.id;
  end loop;

  update public.medication_doses d set status = 'missed'
  where d.status = 'pending' and d.scheduled_at <= now() - interval '2 hours'
    and (profile_id is null or exists (
      select from public.medications m where m.id = d.medication_id and m.care_profile_id = profile_id
    ));
end;
$$;

create function public.record_dose(dose_id uuid, outcome text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if outcome is null or outcome not in ('taken', 'skipped') then
    raise exception 'Select taken or skipped' using errcode = '22023';
  end if;
  update public.medication_doses d set status = outcome, acted_at = now(), actor_id = (select auth.uid())
  from public.medications m
  where d.id = dose_id and m.id = d.medication_id and private.can_access_profile(m.care_profile_id, true)
    and d.local_date <= (now() at time zone d.time_zone)::date;
  if not found then raise exception 'Dose not available' using errcode = '42501'; end if;
end;
$$;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  care_profile_id uuid not null references public.care_profiles on delete cascade,
  kind text not null check (kind in ('dose', 'appointment', 'test', 'refill')),
  source_id uuid not null,
  event_key text not null,
  title text not null,
  body text not null,
  reference_at timestamptz not null,
  scheduled_for timestamptz not null,
  expires_at timestamptz not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, event_key)
);
create index notifications_user_date on public.notifications (user_id, created_at desc);
create index notifications_unread on public.notifications (user_id) where read_at is null;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text not null unique check (length(endpoint) between 12 and 2048 and endpoint like 'https://%'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth_key text not null check (auth_key ~ '^[A-Za-z0-9_-]{22}$'),
  expiration_time timestamptz,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user on public.push_subscriptions (user_id);

create table public.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications on delete cascade,
  subscription_id uuid not null references public.push_subscriptions on delete cascade,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  sent_at timestamptz,
  abandoned_at timestamptz,
  unique (notification_id, subscription_id)
);
create index push_deliveries_ready on public.push_deliveries (next_attempt_at)
where sent_at is null and abandoned_at is null;
create index push_deliveries_subscription on public.push_deliveries (subscription_id);

alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_deliveries enable row level security;
create policy private_notifications on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy read_notifications on public.notifications for update to authenticated using (user_id = (select auth.uid()));
create policy own_push_subscriptions on public.push_subscriptions for all to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.notifications, public.push_subscriptions, public.push_deliveries from public, anon, authenticated;
grant select, update (read_at) on public.notifications to authenticated;
grant select, delete, insert (endpoint, p256dh, auth_key, expiration_time),
  update (endpoint, p256dh, auth_key, expiration_time) on public.push_subscriptions to authenticated;

create function private.enqueue_reminders(profile_id uuid default null) returns void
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
  ), added as (
    insert into public.notifications
      (user_id, care_profile_id, kind, source_id, event_key, title, body, reference_at, scheduled_for, expires_at)
    select p.owner_id, c.care_profile_id, c.kind, c.source_id, c.event_key,
      c.title, p.name || ' · ' || c.body, c.reference_at, c.scheduled_for, c.expires_at
    from candidates c join public.care_profiles p on p.id = c.care_profile_id
    where c.scheduled_for <= now() and c.expires_at > now()
    on conflict (user_id, event_key) do nothing
    returning id, user_id
  )
  insert into public.push_deliveries (notification_id, subscription_id)
  select a.id, s.id from added a join public.push_subscriptions s on s.user_id = a.user_id
  where s.expiration_time is null or s.expiration_time > now()
  on conflict (notification_id, subscription_id) do nothing;
$$;

create function public.refresh_care_profile(profile_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if profile_id is null or not private.can_access_profile(profile_id) then
    raise exception 'Care profile not available' using errcode = '42501';
  end if;
  perform private.reconcile_doses(profile_id);
  if private.owns_profile(profile_id) then perform private.enqueue_reminders(profile_id); end if;
end;
$$;

create function public.run_reminder_tick() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.reconcile_doses();
  perform private.enqueue_reminders();
  delete from public.push_subscriptions where expiration_time <= now();
  update public.push_deliveries d set abandoned_at = now()
  from public.notifications n
  where d.notification_id = n.id and d.sent_at is null and d.abandoned_at is null
    and (d.lease_until is null or d.lease_until <= now()) and (n.expires_at <= now() or d.attempts >= 4);
end;
$$;

create function public.claim_push_deliveries(batch_size integer)
returns table (delivery_id uuid, lease uuid, notification_id uuid, endpoint text, p256dh text, auth_key text, ttl integer)
language sql security definer set search_path = '' as $$
  with ready as (
    select d.id from public.push_deliveries d
    join public.notifications n on n.id = d.notification_id
    join public.push_subscriptions s on s.id = d.subscription_id and s.user_id = n.user_id
    where d.sent_at is null and d.abandoned_at is null and d.next_attempt_at <= now()
      and (d.lease_until is null or d.lease_until <= now()) and d.attempts < 4 and n.expires_at > now()
      and (s.expiration_time is null or s.expiration_time > now())
      and case n.kind
        when 'dose' then exists (
          select from public.medication_doses md join public.medications m on m.id = md.medication_id
          where md.id = n.source_id and md.status = 'pending' and md.scheduled_at = n.reference_at
            and m.archived_at is null and m.reminder_minutes is not null
            and md.scheduled_at - make_interval(mins => m.reminder_minutes) <= now()
        )
        when 'appointment' then exists (
          select from public.appointments a where a.id = n.source_id and a.status = 'scheduled'
            and a.scheduled_at = n.reference_at and a.reminder_minutes is not null
            and a.scheduled_at - make_interval(mins => a.reminder_minutes) <= now()
        )
        when 'test' then exists (
          select from public.medical_tests t where t.id = n.source_id and t.status = 'scheduled'
            and t.scheduled_at = n.reference_at and t.reminder_minutes is not null
            and t.scheduled_at - make_interval(mins => t.reminder_minutes) <= now()
        )
        when 'refill' then exists (
          select from public.medications m where m.id = n.source_id and m.archived_at is null and m.refill_at = n.reference_at
        )
        else false
      end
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

create function public.finish_push_delivery(delivery_id uuid, lease uuid, outcome text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  subscription uuid;
begin
  if outcome is null or outcome not in ('sent', 'retry', 'expired', 'failed') then
    raise exception 'Invalid delivery outcome' using errcode = '22023';
  end if;
  update public.push_deliveries d set
    sent_at = case when outcome = 'sent' then now() else null end,
    abandoned_at = case when outcome in ('expired', 'failed') or (outcome = 'retry' and d.attempts >= 4) then now() else null end,
    next_attempt_at = now() + make_interval(mins => (1 << (d.attempts - 1))),
    lease_token = null, lease_until = null
  where d.id = delivery_id and d.lease_token = lease
  returning d.subscription_id into subscription;
  if outcome = 'expired' and subscription is not null then
    delete from public.push_subscriptions where id = subscription;
  end if;
end;
$$;

create table public.portfolio_rate_limits (
  user_id uuid primary key references auth.users on delete cascade,
  window_at timestamptz not null,
  requests integer not null
);
alter table public.portfolio_rate_limits enable row level security;
revoke all on public.portfolio_rate_limits from public, anon, authenticated;

create function public.allow_portfolio_lookup() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then return false; end if;
  insert into public.portfolio_rate_limits as r (user_id, window_at, requests)
  values ((select auth.uid()), date_trunc('minute', now()), 1)
  on conflict (user_id) do update
  set requests = case when r.window_at = excluded.window_at then r.requests + 1 else 1 end, window_at = excluded.window_at
  where r.window_at <> excluded.window_at or r.requests < 20;
  return found;
end;
$$;

revoke all on function private.reconcile_doses(uuid), private.enqueue_reminders(uuid), private.revise_medication_schedule()
  from public, anon, authenticated;
revoke all on function public.record_dose(uuid, text), public.refresh_care_profile(uuid),
  public.allow_portfolio_lookup(), public.run_reminder_tick(),
  public.claim_push_deliveries(integer), public.finish_push_delivery(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.record_dose(uuid, text), public.refresh_care_profile(uuid),
  public.allow_portfolio_lookup() to authenticated;
grant execute on function public.run_reminder_tick(), public.claim_push_deliveries(integer),
  public.finish_push_delivery(uuid, uuid, text) to service_role;

commit;

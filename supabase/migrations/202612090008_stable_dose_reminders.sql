begin;

create index notifications_dose_occurrence on public.notifications
  (user_id, reference_at, (split_part(event_key, ':', 2))) where kind = 'dose';

create function private.stable_dose_reminder_key() returns trigger
language plpgsql set search_path = '' as $$
declare
  medication text := split_part(new.event_key, ':', 2);
  existing_key text;
begin
  -- Preserve existing delivery history when upgrading from keys that included a wall-clock time.
  select n.event_key into existing_key
  from public.notifications n
  where n.kind = 'dose' and n.user_id = new.user_id and n.reference_at = new.reference_at
    and split_part(n.event_key, ':', 2) = medication
  order by (n.source_id = new.source_id) desc, n.created_at, n.id limit 1;
  new.event_key := coalesce(existing_key, 'dose:' || medication || ':' || extract(epoch from new.reference_at));
  return new;
end;
$$;
revoke all on function private.stable_dose_reminder_key() from public, anon, authenticated;

create trigger stable_dose_reminder_key before insert on public.notifications
for each row when (new.kind = 'dose') execute function private.stable_dose_reminder_key();

commit;

begin;

create function public.export_my_atrial_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  with caller as (
    select u.id, case when lower(u.email) not like '%@accounts.atrial.invalid' then u.email end as email,
      u.created_at, u.email_confirmed_at
    from auth.users u where u.id = (select auth.uid())
  ), owned as (
    select p.* from public.care_profiles p join caller c on p.owner_id = c.id
  ), plans as (
    select m.* from public.medications m join owned p on m.care_profile_id = p.id
  ), doses as (
    select d.* from public.medication_doses d join plans m on d.medication_id = m.id
  )
  select jsonb_build_object(
    'exported_at', now(), 'account', to_jsonb(c),
    'profiles', coalesce((select jsonb_agg(to_jsonb(p)) from owned p), '[]'),
    'caregiver_access_granted', coalesce((select jsonb_agg(to_jsonb(a)) from public.caregiver_access a join owned p on a.care_profile_id = p.id), '[]'),
    'caregiver_access_received', coalesce((select jsonb_agg(to_jsonb(a)) from public.caregiver_access a where a.caregiver_id = c.id), '[]'),
    'caregiver_invitations_sent', coalesce((select jsonb_agg(to_jsonb(i)) from public.caregiver_invites i join owned p on i.care_profile_id = p.id), '[]'),
    'medications', coalesce((select jsonb_agg(to_jsonb(m)) from plans m), '[]'),
    'medication_doses', coalesce((select jsonb_agg(to_jsonb(d)) from doses d), '[]'),
    'dose_history', coalesce((select jsonb_agg(to_jsonb(h) order by h.id) from public.dose_status_history h join doses d on h.dose_id = d.id), '[]'),
    'appointments', coalesce((select jsonb_agg(to_jsonb(a)) from public.appointments a join owned p on a.care_profile_id = p.id), '[]'),
    'medical_tests', coalesce((select jsonb_agg(to_jsonb(t)) from public.medical_tests t join owned p on t.care_profile_id = p.id), '[]'),
    'health_records', coalesce((select jsonb_agg(to_jsonb(r)) from public.health_records r join owned p on r.care_profile_id = p.id), '[]'),
    'notifications', coalesce((select jsonb_agg(to_jsonb(n)) from public.notifications n where n.user_id = c.id), '[]'),
    'push_devices', coalesce((select jsonb_agg(jsonb_build_object('registered_at', s.created_at, 'expires_at', s.expiration_time))
      from public.push_subscriptions s where s.user_id = c.id), '[]'),
    'care_fund_goals', coalesce((select jsonb_agg(to_jsonb(g)) from public.savings_goals g where g.user_id = c.id), '[]'),
    'earn_preferences', coalesce((select jsonb_agg(to_jsonb(p)) from public.earn_preferences p where p.user_id = c.id), '[]'),
    'earn_transactions', coalesce((select jsonb_agg(to_jsonb(t) - 'unsigned_transaction') from public.earn_transactions t where t.user_id = c.id), '[]'),
    'wallet_incoming_transfers', coalesce((select jsonb_agg(to_jsonb(i)) from public.earn_deposits i where i.user_id = c.id), '[]')
  ) from caller c;
$$;
revoke all on function public.export_my_atrial_data() from public, anon, authenticated;
grant execute on function public.export_my_atrial_data() to authenticated;

commit;

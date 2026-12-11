begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(31);

insert into auth.users (id, email, email_confirmed_at) values
  ('d0000000-0000-4000-8000-000000000001', 'link-owner@example.test', now()),
  ('d0000000-0000-4000-8000-000000000002', 'viewer@example.test', now()),
  ('d0000000-0000-4000-8000-000000000003', 'manager@example.test', now()),
  ('d0000000-0000-4000-8000-000000000004', 'unverified@example.test', null),
  ('d0000000-0000-4000-8000-000000000005', 'other@example.test', now());
insert into public.care_profiles (id, owner_id, name, relationship) values
  ('d1000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Example dependant', 'Parent');
insert into public.health_records (care_profile_id, title, category, notes, happened_at, time_zone) values
  ('d1000000-0000-4000-8000-000000000001', 'Caregiver invite fixture', 'note', 'Example note', now(), 'UTC');

select ok(not has_function_privilege('anon', 'public.caregiver_invite_permission(uuid)', 'EXECUTE'), 'signed-out users cannot preview invitations');
select ok(not has_function_privilege('anon', 'public.accept_caregiver_invite(uuid)', 'EXECUTE'), 'signed-out users cannot accept invitations');

set local role authenticated;
set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000001';
select throws_ok($$ select invite_caregiver('d1000000-0000-4000-8000-000000000001', null, 'view') $$,
  '22023', null, 'an invitation requires a named recipient');
select throws_ok($$ select invite_caregiver('d1000000-0000-4000-8000-000000000001', '  ', 'view') $$,
  '22023', null, 'a blank address is rejected');
select throws_ok($$ select invite_caregiver('d1000000-0000-4000-8000-000000000001', 'link-owner@example.test', 'view') $$,
  '22023', null, 'the owner cannot invite themselves');
select throws_ok($$ select invite_caregiver('d1000000-0000-4000-8000-000000000001', 'wallet@accounts.atrial.invalid', 'view') $$,
  '22023', null, 'internal wallet addresses are rejected');
create temporary table invite_keys (label text primary key, id uuid not null);
insert into invite_keys (label, id)
select label, invite_caregiver('d1000000-0000-4000-8000-000000000001', email, permission)
from (values ('viewer', ' Viewer@Example.Test ', 'view'), ('expired', 'manager@example.test', 'manage'),
  ('unverified', 'unverified@example.test', 'view')) as seeds(label, email, permission);
select is(invite_caregiver('d1000000-0000-4000-8000-000000000001', 'viewer@example.test', 'view'),
  (select id from invite_keys where label = 'viewer'), 're-inviting the same address reuses the pending link');
select is((select recipient_email from caregiver_invites where id = (select id from invite_keys where label = 'viewer')),
  'viewer@example.test', 'the recipient email is normalized');
select throws_ok($$ select accept_caregiver_invite((select id from invite_keys where label = 'viewer')) $$,
  '42501', null, 'the owner cannot accept an invitation to another email');

reset role;
update public.caregiver_invites set expires_at = now() - interval '1 second' where id = (select id from invite_keys where label = 'expired');
select throws_ok($$ insert into public.caregiver_invites (care_profile_id, recipient_email, permission)
  values ('d1000000-0000-4000-8000-000000000001', null, 'view') $$, '23514', null, 'active unaddressed invitations fail the table constraint');
insert into public.caregiver_invites (id, care_profile_id, recipient_email, permission, revoked_at)
values ('d2000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', null, 'view', now());

set local role authenticated;
set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000004';
select is((select count(*) from caregiver_invites where id = (select id from invite_keys where label = 'unverified')),
  0::bigint, 'an unverified recipient cannot list their invitation');
select is(caregiver_invite_permission((select id from invite_keys where label = 'unverified')), null::text,
  'an unverified recipient cannot preview their link');
select throws_ok($$ select accept_caregiver_invite((select id from invite_keys where label = 'unverified')) $$,
  '42501', null, 'an unverified recipient cannot accept their link');

set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000005';
select is((select count(*) from caregiver_invites where id in (select id from invite_keys)), 0::bigint,
  'a different account cannot list the invitations');
select is(caregiver_invite_permission((select id from invite_keys where label = 'viewer')), null::text,
  'a different verified email cannot preview the link');
select throws_ok($$ select accept_caregiver_invite((select id from invite_keys where label = 'viewer')) $$,
  '42501', null, 'a different verified email cannot accept the link');
select throws_ok($$ select accept_caregiver_invite('d2000000-0000-4000-8000-000000000001') $$,
  '42501', null, 'a legacy unaddressed link cannot grant access');

set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000002';
select is((select count(*) from caregiver_invites where id = (select id from invite_keys where label = 'viewer')),
  1::bigint, 'the verified recipient can list the pending invitation');
select is(caregiver_invite_permission((select id from invite_keys where label = 'viewer')), 'view',
  'the verified recipient sees the offered permission');
select is((select count(*) from health_records where title = 'Caregiver invite fixture'), 0::bigint, 'previewing gives no access to records');
select is(accept_caregiver_invite((select id from invite_keys where label = 'viewer')),
  'd1000000-0000-4000-8000-000000000001'::uuid, 'the matching recipient can accept');
select is((select recipient_email from caregiver_access where invite_id = (select id from invite_keys where label = 'viewer')),
  'viewer@example.test', 'the grant records the verified recipient address');
select is((select count(*) from health_records where title = 'Caregiver invite fixture'), 1::bigint, 'the viewer can read the shared profile');
with changed as (update health_records set notes = 'Changed' where title = 'Caregiver invite fixture' returning id)
select is((select count(*) from changed), 0::bigint, 'the viewer cannot change records');
select throws_ok($$ select accept_caregiver_invite((select id from invite_keys where label = 'viewer')) $$,
  '42501', null, 'a link can only be accepted once');

reset role;
update auth.users set email = 'changed@example.test' where id = 'd0000000-0000-4000-8000-000000000002';
set local role authenticated;
select is((select count(*) from caregiver_access where invite_id = (select id from invite_keys where label = 'viewer')), 0::bigint,
  'a different current email cannot list the grant');
select is((select count(*) from health_records where title = 'Caregiver invite fixture'), 0::bigint,
  'a different current email cannot read shared care data');

set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000003';
select throws_ok($$ select accept_caregiver_invite((select id from invite_keys where label = 'expired')) $$,
  '42501', null, 'expired links cannot be accepted by the matching email');
set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000001';
update invite_keys set id = invite_caregiver('d1000000-0000-4000-8000-000000000001', 'manager@example.test', 'manage')
where label = 'expired';
set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000003';
select is(accept_caregiver_invite((select id from invite_keys where label = 'expired')),
  'd1000000-0000-4000-8000-000000000001'::uuid, 'the manager can accept a renewed invitation');
with changed as (update health_records set notes = 'Managed' where title = 'Caregiver invite fixture' returning id)
select is((select count(*) from changed), 1::bigint, 'the manager can edit shared records');
set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000001';
select revoke_caregiver_invite((select id from invite_keys where label = 'expired'));
set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000003';
select is((select count(*) from health_records where title = 'Caregiver invite fixture'), 0::bigint,
  'revoking a claimed invitation removes access to shared records');

reset role;
select * from finish();
rollback;

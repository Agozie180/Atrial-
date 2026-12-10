begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(24);

insert into auth.users (id, email, email_confirmed_at) values
  ('d0000000-0000-4000-8000-000000000001', 'link-owner@example.test', now()),
  ('d0000000-0000-4000-8000-000000000002', 'first-guest@example.test', now()),
  ('d0000000-0000-4000-8000-000000000003', 'second-guest@example.test', now()),
  ('d0000000-0000-4000-8000-000000000004', 'unverified-guest@example.test', null);
insert into public.care_profiles (id, owner_id, name, relationship) values
  ('d1000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Example dependant', 'Parent');
insert into public.health_records (care_profile_id, title, category, notes, happened_at, time_zone) values
  ('d1000000-0000-4000-8000-000000000001', 'Shareable invite fixture', 'note', 'Example note', now(), 'UTC');

select ok(not has_function_privilege('anon', 'public.caregiver_invite_permission(uuid)', 'EXECUTE'), 'signed-out users cannot preview links');
select ok(not has_function_privilege('anon', 'public.accept_caregiver_invite(uuid)', 'EXECUTE'), 'signed-out users cannot claim links');

set local role authenticated;
set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000001';
create temporary table invite_keys (label text primary key, id uuid not null);
insert into invite_keys (label, id)
select name, public.invite_caregiver('d1000000-0000-4000-8000-000000000001', null, permission)
from (values ('pending', 'view'), ('second', 'manage'), ('expired', 'view'), ('revoked', 'view')) as seeds(name, permission);
select is((select count(*) from public.caregiver_invites where id in (select id from invite_keys) and recipient_email is null),
  4::bigint, 'the owner can create distinct links without entering an address');
select throws_ok($$ select public.accept_caregiver_invite((select id from invite_keys where label = 'pending')) $$,
  '42501', null, 'an owner cannot claim their own link');
select lives_ok($$ select public.revoke_caregiver_invite((select id from invite_keys where label = 'revoked')) $$,
  'an owner can revoke an unclaimed link');

reset role;
update public.caregiver_invites set expires_at = now() - interval '1 second' where id = (select id from invite_keys where label = 'expired');

set local role authenticated;
set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000004';
select is(public.caregiver_invite_permission((select id from invite_keys where label = 'pending')), null::text, 'an unverified account cannot preview a link');
select throws_ok($$ select public.accept_caregiver_invite((select id from invite_keys where label = 'pending')) $$,
  '42501', null, 'an unverified account cannot claim a link');

set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000002';
select is((select count(*) from public.caregiver_invites where id in (select id from invite_keys)), 0::bigint, 'another account cannot list link rows');
select is(public.caregiver_invite_permission((select id from invite_keys where label = 'pending')), 'view', 'an eligible link holder sees the offered permission');
select is((select count(*) from public.health_records where title = 'Shareable invite fixture'), 0::bigint, 'opening the link does not grant reads');
select is(public.accept_caregiver_invite((select id from invite_keys where label = 'pending')),
  'd1000000-0000-4000-8000-000000000001'::uuid, 'a recipient can claim without a pre-entered email');
select is((select recipient_email from public.caregiver_access where invite_id = (select id from invite_keys where label = 'pending')),
  'first-guest@example.test', 'the owner grant records the claimant’s contact email');
select is((select count(*) from public.health_records where title = 'Shareable invite fixture'), 1::bigint, 'the viewer can read the shared profile');
with changed as (update public.health_records set notes = 'Changed' where title = 'Shareable invite fixture' returning id)
select is((select count(*) from changed), 0::bigint, 'the viewer cannot write healthcare records');
select throws_ok($$ select public.accept_caregiver_invite((select id from invite_keys where label = 'second')) $$,
  '23505', null, 'an existing member cannot consume a second link or replace their permission');

set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000003';
select is(public.caregiver_invite_permission((select id from invite_keys where label = 'pending')), null::text, 'a claimed link is unavailable to a second account');
select throws_ok($$ select public.accept_caregiver_invite((select id from invite_keys where label = 'pending')) $$,
  '42501', null, 'a link cannot be claimed twice');
select is(public.caregiver_invite_permission((select id from invite_keys where label = 'expired')), null::text, 'an expired link cannot be previewed');
select throws_ok($$ select public.accept_caregiver_invite((select id from invite_keys where label = 'expired')) $$,
  '42501', null, 'an expired link cannot be claimed');
select throws_ok($$ select public.accept_caregiver_invite((select id from invite_keys where label = 'revoked')) $$,
  '42501', null, 'a revoked link cannot be claimed');
select is(public.accept_caregiver_invite((select id from invite_keys where label = 'second')),
  'd1000000-0000-4000-8000-000000000001'::uuid, 'the second link stays available to a different recipient');
with changed as (update public.health_records set notes = 'Managed' where title = 'Shareable invite fixture' returning id)
select is((select count(*) from changed), 1::bigint, 'the manager can edit the shared profile');

set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000001';
select public.revoke_caregiver_invite((select id from invite_keys where label = 'second'));
set local request.jwt.claim.sub = 'd0000000-0000-4000-8000-000000000003';
select is((select count(*) from public.health_records where title = 'Shareable invite fixture'), 0::bigint, 'revoking the claimed link removes its grant');
with changed as (update public.health_records set notes = 'Revoked' where title = 'Shareable invite fixture' returning id)
select is((select count(*) from changed), 0::bigint, 'the revoked manager cannot edit the profile');

reset role;
select * from finish();
rollback;

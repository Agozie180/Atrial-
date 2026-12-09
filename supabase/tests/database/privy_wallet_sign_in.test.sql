begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);

insert into auth.users (id, email, email_confirmed_at) values
  ('03000000-0000-4000-8000-000000000001', 'legacy-privy@example.test', now()),
  ('03000000-0000-4000-8000-000000000002', 'other-privy@example.test', now()),
  ('03000000-0000-4000-8000-000000000003', 'unverified-privy@example.test', null),
  ('03000000-0000-4000-8000-000000000004', 'wallet-only@accounts.atrial.invalid', now());

insert into public.care_profiles (id, owner_id, kind, name, relationship) values
  ('13000000-0000-4000-8000-000000000001', '03000000-0000-4000-8000-000000000002', 'dependant', 'Dependant', 'Child');
insert into public.caregiver_invites (id, care_profile_id, recipient_email, permission) values
  ('23000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000001', 'wallet-only@accounts.atrial.invalid', 'view');

set local role service_role;
select is(public.claim_privy_email('legacy-privy@example.test', 'did:privy:verified-email'),
  '03000000-0000-4000-8000-000000000001'::uuid, 'a direct email verification can claim the existing account');
select is(public.claim_privy_email('legacy-privy@example.test', 'did:privy:verified-email'),
  '03000000-0000-4000-8000-000000000001'::uuid, 'a retry returns the same account');
select is(public.claim_privy_email('legacy-privy@example.test', 'did:privy:different'), null::uuid,
  'a different Privy identity cannot replace an existing link');
select is(public.claim_privy_email('other-privy@example.test', 'did:privy:verified-email'), null::uuid,
  'a Privy identity cannot claim a second account');
select is(public.claim_privy_email('unverified-privy@example.test', 'did:privy:unconfirmed'), null::uuid,
  'a previously unverified account cannot gain access by linking');
select is(public.claim_privy_email('wallet-only@accounts.atrial.invalid', 'did:privy:reserved'), null::uuid,
  'internal account addresses cannot be used to claim accounts');
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '03000000-0000-4000-8000-000000000004';
select throws_ok($$select public.claim_privy_email('other-privy@example.test', 'did:privy:fake')$$,
  '42501', null, 'a browser session cannot link an email directly');
select is(private.verified_email(), null::text, 'an internal address is not a verified contact');
select is((select count(*)::integer from public.caregiver_invites), 0, 'a wallet-only account cannot see an invitation for its internal address');
select throws_ok($$select public.accept_caregiver_invite('23000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'an internal address cannot accept a caregiver invitation');
reset role;

select * from finish();
rollback;

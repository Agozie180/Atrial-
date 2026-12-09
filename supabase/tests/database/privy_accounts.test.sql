begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('02000000-0000-4000-8000-000000000001', 'privy-owner@example.test', now(),
    '{"atrial_privy_user_id":"did:privy:owner"}', '{}'),
  ('02000000-0000-4000-8000-000000000002', 'privy-other@example.test', now(),
    '{}', '{"atrial_privy_user_id":"did:privy:spoof"}');

select is((select user_id from public.privy_accounts where privy_user_id = 'did:privy:owner'),
  '02000000-0000-4000-8000-000000000001'::uuid, 'server-created accounts register their Privy identity');
select is((select count(*)::integer from public.privy_accounts where privy_user_id = 'did:privy:spoof'),
  0, 'user-editable metadata cannot register a Privy identity');
select throws_ok($$ insert into auth.users (id, email, raw_app_meta_data) values
  ('02000000-0000-4000-8000-000000000003', 'privy-duplicate@example.test', '{"atrial_privy_user_id":"did:privy:owner"}') $$,
  '23505', null, 'a duplicate DID rolls back Auth user creation');

set local role anon;
select throws_ok($$ select * from public.privy_accounts $$, '42501', null, 'anonymous users cannot read Privy links');
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '02000000-0000-4000-8000-000000000001';
select is((select privy_user_id from public.privy_accounts), 'did:privy:owner', 'a user can read their own link');
select throws_ok($$ delete from public.privy_accounts $$, '42501', null, 'a user cannot remove their link directly');
set local request.jwt.claim.sub = '02000000-0000-4000-8000-000000000002';
select is((select count(*)::integer from public.privy_accounts), 0, 'other users cannot read the link');
select throws_ok($$ insert into public.privy_accounts values ('02000000-0000-4000-8000-000000000002', 'did:privy:forged') $$,
  '42501', null, 'a regular user cannot insert even their own link');
reset role;

set local role service_role;
select lives_ok($$ insert into public.privy_accounts values ('02000000-0000-4000-8000-000000000002', 'did:privy:linked') $$,
  'the server can link an existing Atrial user');
reset role;

insert into auth.users (id, email) values ('02000000-0000-4000-8000-000000000004', 'privy-admin@example.test');
update auth.users set raw_app_meta_data = '{"atrial_privy_user_id":"did:privy:later"}'
where id = '02000000-0000-4000-8000-000000000004';
select is((select privy_user_id from public.privy_accounts where user_id = '02000000-0000-4000-8000-000000000004'),
  'did:privy:later', 'the Auth Admin API can assign its metadata after inserting the user');
select lives_ok($$ update auth.users set raw_app_meta_data = raw_app_meta_data || '{"provider":"email"}'
  where id = '02000000-0000-4000-8000-000000000004' $$, 'unrelated metadata changes preserve an existing Privy link');

delete from auth.users where id = '02000000-0000-4000-8000-000000000001';
select is((select count(*)::integer from public.privy_accounts where privy_user_id = 'did:privy:owner'),
  0, 'deleting the Auth account removes its Privy link');
select * from finish();
rollback;

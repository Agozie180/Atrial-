begin;

-- The owner predicate also evaluates against a new row in INSERT ... RETURNING.
drop policy view_profile on public.care_profiles;
create policy view_profile on public.care_profiles for select to authenticated
using (owner_id = (select auth.uid()) or private.can_access_profile(id));

commit;

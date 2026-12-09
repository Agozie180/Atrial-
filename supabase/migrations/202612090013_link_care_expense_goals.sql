begin;

alter table public.savings_goals
  add column appointment_id uuid references public.appointments(id) on delete set null,
  add column medical_test_id uuid references public.medical_tests(id) on delete set null,
  add constraint savings_goal_one_care_event check (appointment_id is null or medical_test_id is null);

create unique index savings_goals_appointment
  on public.savings_goals (appointment_id) where appointment_id is not null;
create unique index savings_goals_medical_test
  on public.savings_goals (medical_test_id) where medical_test_id is not null;

drop policy manage_own_goals on public.savings_goals;
create policy manage_own_goals on public.savings_goals for all to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and (appointment_id is null or exists (
    select 1 from public.appointments a
    join public.care_profiles p on p.id = a.care_profile_id
    where a.id = appointment_id and p.owner_id = (select auth.uid())
  ))
  and (medical_test_id is null or exists (
    select 1 from public.medical_tests t
    join public.care_profiles p on p.id = t.care_profile_id
    where t.id = medical_test_id and p.owner_id = (select auth.uid())
  ))
);

grant insert (appointment_id, medical_test_id) on public.savings_goals to authenticated;

commit;

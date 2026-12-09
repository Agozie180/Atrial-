begin;

alter table public.savings_goals
  add column saved_usd numeric(12,2) not null default 0
    check (saved_usd between 0 and 9999999999.99);

grant insert (saved_usd), update (saved_usd) on public.savings_goals to authenticated;

commit;

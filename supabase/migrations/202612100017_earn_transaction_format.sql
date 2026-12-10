begin;
alter table public.earn_transactions add column wrapped_sol boolean not null default false;
commit;

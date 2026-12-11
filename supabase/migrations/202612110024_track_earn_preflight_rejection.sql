begin;

alter table public.earn_transactions
  drop constraint earn_transactions_failure_check,
  add constraint earn_transactions_failure_check
    check (failure in ('chain-rejected', 'preflight-rejected', 'blockhash-expired', 'wallet-cancelled', 'accounting-unavailable'));

commit;

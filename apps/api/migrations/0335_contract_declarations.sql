alter table premium_terminations
  add column contract text not null default 'premium' check (contract in ('premium', 'organisation', 'academy')),
  add column reference text not null default '' check (length(reference) <= 500),
  add column forwarded jsonb not null default '[]'::jsonb;

alter table premium_terminations drop constraint premium_terminations_outcome_check;
alter table premium_terminations add constraint premium_terminations_outcome_check
  check (outcome in ('cancelled', 'withdrawn', 'already_ended', 'not_found', 'late_withdrawal', 'forwarded', 'received'));

comment on table premium_terminations is 'Every cancellation and withdrawal sent through the public form (ADR 0092, ADR 0277): Pro, purchases from organisations, course requests and point packs.';

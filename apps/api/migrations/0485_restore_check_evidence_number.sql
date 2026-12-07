-- deploy: expand
alter table restore_checks
  add column evidence_year integer,
  add column evidence_seq integer;

update restore_checks r set evidence_year = n.year, evidence_seq = n.seq
from (
  select id, extract(year from started_at at time zone 'UTC')::int as year,
    row_number() over (partition by extract(year from started_at at time zone 'UTC') order by started_at, id)::int as seq
  from restore_checks
) n
where n.id = r.id;
create function restore_checks_evidence() returns trigger
  language plpgsql
  set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'UPDATE' then
    new.evidence_year := old.evidence_year;
    new.evidence_seq := old.evidence_seq;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('restore_checks_evidence'));
  new.evidence_year := extract(year from new.started_at at time zone 'UTC')::int;
  select coalesce(max(evidence_seq), 0) + 1 into new.evidence_seq from restore_checks where evidence_year = new.evidence_year;
  return new;
end $$;

create trigger restore_checks_evidence before insert or update on restore_checks
  for each row execute function restore_checks_evidence();

alter table restore_checks
  alter column evidence_year set not null,
  alter column evidence_seq set not null,
  add constraint restore_checks_evidence_key unique (evidence_year, evidence_seq);

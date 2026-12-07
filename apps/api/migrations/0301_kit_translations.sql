alter table kit_jobs drop constraint kit_jobs_kind_check;
alter table kit_jobs add constraint kit_jobs_kind_check check (kind in ('write', 'check', 'plan', 'path', 'verify', 'scout', 'translate'));
alter table kit_jobs drop constraint kit_jobs_block_check;
alter table kit_jobs add constraint kit_jobs_block_check check ((kind in ('plan', 'path', 'verify', 'scout', 'translate')) = (block_id is null));

create table kit_translations (
  topic_id    uuid not null references kit_topics (id) on delete cascade,
  language    text not null check (language in ('en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'ro', 'hu', 'bg', 'hr', 'cs', 'da', 'fi', 'el', 'lv', 'sk', 'sl', 'sv', 'et', 'lt')),
  kind        text not null check (kind in ('topic', 'competency', 'module', 'project', 'milestone')),
  ref         text not null,
  field       text not null,
  text        text not null,
  source_hash text not null,
  updated_at  timestamptz not null default now(),
  primary key (topic_id, language, kind, ref, field)
);

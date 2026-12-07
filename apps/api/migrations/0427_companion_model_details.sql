alter table companion_models
  add column version          text check (version ~ '^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$'),
  add column parameter_count  bigint check (parameter_count between 1000000 and 10000000000000),
  add column quantization     text check (quantization ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,29}$'),
  add column context_tokens   int check (context_tokens between 512 and 100000000),
  add column languages        text[] not null default '{}'
    check (cardinality(languages) <= 80 and array_to_string(languages, ',') ~ '^([a-z]{2,3}(-[A-Za-z0-9]{2,8})*(,|$))*$'),
  add column capabilities     text[] not null default '{}'
    check (capabilities <@ array['chat', 'instructions', 'tools', 'json', 'vision', 'reasoning']::text[]),
  add column summary_de       text check (length(summary_de) between 1 and 400),
  add column summary_en       text check (length(summary_en) between 1 and 400),
  add column released_on      date;

do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant update (version, parameter_count, quantization, context_tokens, languages, capabilities, summary_de, summary_en,
      released_on) on companion_models to academy_admin_core;
  end if;
end $$;
update companion_models set
  version = '25.12',
  parameter_count = 3400000000,
  quantization = 'Q4_K_M',
  context_tokens = 262144,
  languages = array['en', 'fr', 'es', 'de', 'it', 'pt', 'nl', 'zh', 'ja', 'ko', 'ar'],
  capabilities = array['chat', 'instructions', 'tools', 'json'],
  summary_de = 'Kleines, sparsames Sprachmodell von Mistral AI für Gespräche und Anweisungen. '
    || 'Es versteht und schreibt Deutsch, Englisch und neun weitere Sprachen und läuft ganz auf dem Gerät.',
  summary_en = 'A small, efficient language model by Mistral AI for chat and instructions. '
    || 'It reads and writes English, German and nine other languages, and runs entirely on the device.',
  released_on = date '2025-12-02'
where id = 'ministral-3-3b-instruct-2512-q4_k_m';

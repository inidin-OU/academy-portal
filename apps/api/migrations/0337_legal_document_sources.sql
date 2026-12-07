
alter table legal_documents
  add column source text not null default 'termly' check (source in ('termly', 'own')),
  add column sync boolean not null default true,
  add column default_language text not null default 'en' check (default_language ~ '^[a-z]{2}$'),
  alter column termly_id drop not null,
  add constraint legal_documents_termly_has_id check (source <> 'termly' or termly_id is not null);
alter table platform_legal_texts drop constraint platform_legal_texts_key_check;
alter table platform_legal_texts
  add constraint platform_legal_texts_key_check
    check (key in ('imprint', 'terms', 'sales', 'privacy', 'withdrawal', 'cookies', 'acceptableUse', 'disclaimer')),
  alter column blocks drop not null,
  add column markdown text check (length(markdown) <= 500000),
  add column html text check (length(html) <= 2000000),
  add column translated_from text check (translated_from ~ '^[a-z]{2}$');
update platform_legal_texts t set
  markdown = concat_ws(E'\n\n',
    case when t.stand is not null then '*' || replace(replace(replace(replace(t.stand, '\', '\\'), '*', '\*'), '_', '\_'), '#', '\#') || '*' end,
    (select string_agg(concat_ws(E'\n\n',
        case when b->>'heading' is not null then '## ' || replace(replace(replace(replace(b->>'heading', '\', '\\'), '*', '\*'), '_', '\_'), '#', '\#') end,
        (select string_agg(
            (select string_agg(replace(replace(replace(replace(line, '\', '\\'), '*', '\*'), '_', '\_'), '#', '\#'), E'  \n' order by n) from jsonb_array_elements_text(p) with ordinality as l(line, n)),
            E'\n\n' order by m)
          from jsonb_array_elements(b->'paragraphs') with ordinality as q(p, m))),
      E'\n\n' order by k)
      from jsonb_array_elements(t.blocks) with ordinality as s(b, k))),
  html = concat(
    case when t.stand is not null then '<p><em>' || replace(replace(replace(t.stand, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</em></p>' end,
    (select string_agg(concat(
        case when b->>'heading' is not null then '<h2>' || replace(replace(replace(b->>'heading', '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</h2>' end,
        (select string_agg(
            '<p>' || (select string_agg(replace(replace(replace(line, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '<br />' order by n) from jsonb_array_elements_text(p) with ordinality as l(line, n)) || '</p>',
            '' order by m)
          from jsonb_array_elements(b->'paragraphs') with ordinality as q(p, m))),
      '' order by k)
      from jsonb_array_elements(t.blocks) with ordinality as s(b, k)))
where t.markdown is null and t.blocks is not null;
insert into legal_documents (key, source, default_language)
select 'withdrawal', 'own', coalesce((select language from platform_legal_texts where key = 'withdrawal' order by language = 'de' desc, language limit 1), 'de')
where exists (select 1 from platform_legal_texts where key = 'withdrawal')
  and not exists (select 1 from legal_documents where key = 'withdrawal');

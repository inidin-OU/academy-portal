alter table kit_compositions add column language text check (language in ('en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'ro', 'hu', 'bg', 'hr', 'cs', 'da', 'fi', 'el', 'lv', 'sk', 'sl', 'sv', 'et', 'lt'));
update kit_compositions c set language = t.language from kit_projects p join kit_topics t on t.id = p.topic_id where p.id = c.project_id;
alter table kit_compositions alter column language set not null;

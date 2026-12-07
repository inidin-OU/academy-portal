-- deploy: expand
alter table cmi5_actors add column lms_origin text not null default '';
alter table cmi5_actors drop constraint cmi5_actors_pkey;
alter table cmi5_actors add primary key (tenant_id, lms_origin, home_page, name);

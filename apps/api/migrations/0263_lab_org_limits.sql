
update pricing_plans set quotas = quotas || case key
  when 'free' then '{"labPlaces": 0, "labHours": 0, "labStorageGb": 0}'::jsonb
  when 'pro' then '{"labPlaces": 0, "labHours": 0, "labStorageGb": 0}'::jsonb
  when 'business' then '{"labPlaces": 0, "labHours": 0, "labStorageGb": 0}'::jsonb
  else '{"labPlaces": 0, "labHours": 0, "labStorageGb": 0}'::jsonb
end
where not quotas ? 'labPlaces';

alter table organisation_usage
  add column lab_minutes integer not null default 0,
  add column lab_bytes bigint not null default 0,
  add column lab_peak_places integer not null default 0;
alter table lab_projects add column probe_of uuid references lab_environments (id) on delete cascade;

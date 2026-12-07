-- deploy: expand (ADR 0493, step K5)
alter table tenants add column if not exists lab_images_allowed boolean not null default false;

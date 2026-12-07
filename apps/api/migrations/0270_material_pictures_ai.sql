alter table material_standard_entries
  add column picture_queued boolean not null default false,
  add column picture_error text check (length(picture_error) <= 300);
create index material_standard_entries_queued on material_standard_entries (updated_at) where picture_queued;

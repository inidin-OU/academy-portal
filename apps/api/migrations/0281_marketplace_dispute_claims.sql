
alter table marketplace_entries add column note text check (char_length(note) <= 300);
alter table marketplace_entries add column created_by uuid references accounts (id) on delete set null;

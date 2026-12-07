alter table payment_settings add column vat_note text check (char_length(vat_note) <= 300);

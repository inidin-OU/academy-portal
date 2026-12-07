alter table companion_models drop constraint companion_models_format_check;
alter table companion_models add constraint companion_models_format_check check (format in ('gguf', 'litertlm'));
alter table companion_models drop constraint companion_models_file_name_check;
alter table companion_models add constraint companion_models_file_name_check
  check (file_name ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,159}\.(gguf|litertlm)$');
alter table companion_models add constraint companion_models_format_matches_file
  check ((format = 'gguf' and file_name ~ '\.gguf$') or (format = 'litertlm' and file_name ~ '\.litertlm$'));


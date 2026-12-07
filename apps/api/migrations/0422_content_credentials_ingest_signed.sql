alter table platform_content_credentials_settings add column ingest_signed boolean not null default false;
alter table platform_content_credentials_samples drop constraint platform_content_credentials_samples_format_check;
alter table platform_content_credentials_samples add constraint platform_content_credentials_samples_format_check
  check (format in ('png', 'jpeg', 'mp4', 'mp3', 'wav', 'pdf', 'png-upload', 'jpeg-derived', 'm4a', 'mp4-cut'));

alter table cmi5_packages
  add column lms_fetch_origin text,
  add column lms_endpoint_origin text,
  add column lms_bound_at timestamptz;

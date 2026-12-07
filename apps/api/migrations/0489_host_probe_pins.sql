-- deploy: expand
create table host_probe_pins (
  address      text primary key check (address ~ '^[0-9]{1,3}(\.[0-9]{1,3}){3}$'),
  cert_sha256  text not null check (cert_sha256 ~ '^([0-9A-F]{2}:){31}[0-9A-F]{2}$'),
  pinned_at    timestamptz not null default now()
);

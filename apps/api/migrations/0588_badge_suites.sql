-- deploy: expand (new columns with defaults and a wider key on badge_issuer_keys; the code before this release reads none of them)
alter table badge_issuer_keys add column suite text not null default 'jose-eddsa-ed25519';
alter table badge_issuer_keys drop constraint badge_issuer_keys_pkey, add primary key (tenant_id, suite);

alter table badges
  add column suite text not null default 'jose-eddsa-ed25519',
  add column kid text;

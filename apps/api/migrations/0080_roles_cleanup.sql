
drop trigger users_legacy_role on users;
drop function users_legacy_role();
drop function role_can(text, text);

alter table users
  drop column role,
  drop column password_hash,
  drop column password_changed_at,
  drop column totp_secret,
  drop column totp_enabled_at;
do $$
declare t text;
begin
  foreach t in array array['passkeys', 'recovery_codes', 'user_identities'] loop
    execute format('drop policy tenant_isolation on %I', t);
    execute format('alter table %I disable row level security', t);
    execute format('revoke all on %I from academy_app', t);
    execute format('alter table %I drop column tenant_id, drop column user_id', t);
    execute format('delete from %I where account_id is null', t);
    execute format('alter table %I alter column account_id set not null', t);
  end loop;
end $$;

-- deploy: expand
insert into platform_settings (key, value, updated_at)
select 'twoFactorForAdminsSince', to_jsonb(now()::text), now()
where not exists (select 1 from platform_settings where key = 'twoFactorForAdmins' and value = 'true'::jsonb)
on conflict (key) do update set value = excluded.value, updated_at = now();

insert into platform_settings (key, value, updated_at) values ('twoFactorForAdmins', 'true'::jsonb, now())
on conflict (key) do update set value = 'true'::jsonb, updated_at = now() where platform_settings.value <> 'true'::jsonb;

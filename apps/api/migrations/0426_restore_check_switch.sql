insert into platform_settings (key, value)
select 'restoreCheck', jsonb_build_object('enabled', true, 'system', 'commands', 'since', to_jsonb(min(started_at)))
from restore_checks
having count(*) > 0
on conflict (key) do nothing;

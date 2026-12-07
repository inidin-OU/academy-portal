alter table teams_apps add column package_host text;
update teams_apps set package_host = 'unknown';

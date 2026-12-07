-- deploy: expand
alter table cmi5_sessions alter column auth_token drop not null;
update cmi5_sessions set auth_token = null where status = 'terminated';

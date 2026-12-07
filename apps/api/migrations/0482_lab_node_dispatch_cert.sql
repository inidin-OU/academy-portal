-- deploy: expand
alter table lab_nodes
  add column dispatch_cert text
    check (dispatch_cert is null or (length(dispatch_cert) < 8192 and dispatch_cert like '-----BEGIN CERTIFICATE-----%'));
create function lab_nodes_drop_dispatch_cert() returns trigger
  language plpgsql
  set search_path = pg_catalog
as $$
begin
  if new.status = 'removed' then
    new.dispatch_cert := null;
  end if;
  return new;
end
$$;

create trigger lab_nodes_drop_dispatch_cert
  before insert or update of status, dispatch_cert on lab_nodes
  for each row execute function lab_nodes_drop_dispatch_cert();

alter table server_alerts drop constraint server_alerts_metric_check;
alter table server_alerts add constraint server_alerts_metric_check
  check (metric in ('load', 'memory', 'disk', 'connections', 'service'));

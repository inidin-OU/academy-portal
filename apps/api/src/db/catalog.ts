import type { Sql } from "./client.js";

/**
 * Every column of every table in `public` that has a `tenant_id`, in column order, with the type
 * named as information_schema.columns.data_type names it ("text", "bytea", "ARRAY",
 * "USER-DEFINED", "tstzrange" …). Read from pg_catalog: the same question through
 * information_schema's views took 20 s and more on a database with ~350 such tables (the
 * organisation export and erasure), here it takes milliseconds.
 */
export async function tenantTableColumns(sql: Sql) {
  return sql<{ tableName: string; columnName: string; dataType: string }[]>`
    select r.relname as table_name, a.attname as column_name,
      case
        when ty.typcategory = 'A' then 'ARRAY'
        when ty.typnamespace <> 'pg_catalog'::regnamespace or ty.typtype in ('e', 'c', 'd') then 'USER-DEFINED'
        else format_type(a.atttypid, null)
      end as data_type
    from pg_class r
    join pg_namespace n on n.oid = r.relnamespace and n.nspname = 'public'
    join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
    join pg_type ty on ty.oid = a.atttypid
    where r.relkind in ('r', 'p')
      and exists (select 1 from pg_attribute k where k.attrelid = r.oid and k.attname = 'tenant_id' and k.attnum > 0 and not k.attisdropped)
    order by r.relname, a.attnum`;
}

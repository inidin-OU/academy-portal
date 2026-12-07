import type { Sql } from "../../db/client.js";

/**
 * Own lab projects of organisation accounts from before the lab kept to courses, classes and tasks
 * (ADR 0201). They are test data: no copy, no way back. They go only when the platform's operations
 * team presses delete in the admin console after reading its report, never by themselves on a
 * deploy. Task copies and test projects of environments stay; so do own projects made since.
 */
const OLD_OWN = (sql: Sql) => sql`
  p.tenant_id is not null and p.task_id is null and p.probe_of is null
  and p.created_at < coalesce((select applied_at from schema_migrations where name = '0263_lab_org_limits.sql'), now())
`;

/**
 * Deletes the old own projects that no session is using now, with their saved states' archives in
 * the object store. From a platform job (ADR 0262).
 */
export async function deleteOldOwnProjects(
  sql: Sql,
  forget: (projectId: string) => Promise<void>,
  log: { error(obj: unknown, msg?: string): void },
): Promise<{ projects: number; organisations: number }> {
  const gone = await sql<{ id: string; tenantId: string }[]>`
    delete from lab_projects p where ${OLD_OWN(sql)}
      and not exists (select 1 from lab_sessions s where s.project_id = p.id and s.status in ('starting', 'running', 'stopping'))
    returning p.id, p.tenant_id
  `;
  for (const p of gone)
    await forget(p.id).catch((err: unknown) => log.error({ err, project: p.id }, "removing the saved states failed"));
  return { projects: gone.length, organisations: new Set(gone.map((p) => p.tenantId)).size };
}

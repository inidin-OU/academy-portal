/** The end of a run that did not succeed: the run closed in its own transaction and the administrators alerted. */
import type { HrRunCounts, Locale } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { notFound } from "../../errors.js";
import { renderMail } from "../../mail/templates.js";
import { toRun, type ConnectionRow, type HrDeps, type RunOptions, type RunRow } from "./types.js";
import { warnIgnored } from "../../logging/ignored.js";

/** The run being finished: who started it, its connection as read at the start, and its id. */
export interface RunCtx {
  deps: HrDeps;
  tenantId: string;
  opts: RunOptions;
  c: ConnectionRow;
  runId: string;
}

/**
 * Closes the run if it is still running and answers it as stored. Only the call that closed a failed run sends the
 * alert; a webhook run that ended this way waits two minutes before its retry.
 */
export async function finishRun(
  ctx: RunCtx,
  status: "succeeded" | "failed",
  counts: Partial<HrRunCounts>,
  error: string | null,
  code: string | null = null,
) {
  const { deps, tenantId, opts, c, runId } = ctx;
  const { sql } = deps;
  const changed = await withTenant(sql, { tenantId }, async (tx) => {
    await tx`select id from tenants where id = ${tenantId} for update`;
    const [finished] =
      await tx`update hr_runs set status = ${status}, counts = ${tx.json(counts)}, error = ${error}, error_code = ${code}, finished_at = now() where id = ${runId} and status = 'running' returning id`;
    if (finished)
      await tx`update hr_connections set last_run_at = now() where id = ${c.id} and revision = ${c.revision}`;
    if (finished && opts.trigger === "webhook")
      await tx`update hr_connections set hook_retry_at = now() + interval '2 minutes'
        where id = ${c.id} and hook_revision = ${c.hookRevision}`;
    return !!finished;
  });
  const [run] = await withTenant(sql, { tenantId }, (tx) => tx<RunRow[]>`select * from hr_runs where id = ${runId}`);
  if (!run) throw notFound("HR run");
  if (changed && run.status === "failed") await notifyFailure(deps, tenantId, c);
  return toRun(run);
}

/** Administrators receive a generic alert, with no personnel data, at most once per day. */
async function notifyFailure(deps: HrDeps, tenantId: string, c: ConnectionRow): Promise<void> {
  if (!deps.mailer) return;
  try {
    const [claimed] =
      await deps.sql`update hr_connections set failure_alerted_at = now() where tenant_id = ${tenantId} and id = ${c.id}
      and revision = ${c.revision} and (failure_alerted_at is null or failure_alerted_at < now() - interval '24 hours') returning id`;
    if (!claimed) return;
    const admins = await deps.sql<{ name: string; email: string; locale: Locale | null; organisation: string }[]>`
      select u.name, u.email, u.locale, t.name as organisation from users u join tenants t on t.id = u.tenant_id
      where u.tenant_id = ${tenantId} and u.erased_at is null and u.suspended_at is null and roles_can(u.roles, 'manageOrg') and u.email not like '%.invalid'`;
    for (const a of admins)
      await deps.mailer.send(
        renderMail("hr_sync_failed", a.locale, a.email, {
          name: a.name,
          organisation: a.organisation,
          link: `${deps.config.webUrl}/admin/integrations#hr`,
        }),
      );
  } catch (err) {
    deps.log?.error({ err, tenantId }, "HR failure notification failed");
    await deps.sql`update hr_connections set failure_alerted_at = now() - interval '23 hours 55 minutes' where tenant_id = ${tenantId} and id = ${c.id}`.catch(
      warnIgnored(
        "hr.failure-alert-note",
        "the time of the HR failure notice couldn't be reset: it may come again sooner",
      ),
    );
  }
}

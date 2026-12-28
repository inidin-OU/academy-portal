import { z } from "zod";
import { withTenant } from "../db/client.js";
import { HttpError } from "../errors.js";
import { audit } from "../compliance/audit.js";
import { platformAudit } from "../auth/platform.js";
import { withLogContext } from "../logging/context.js";

/*
 * Platform jobs (ADR 0262, the contract in docs/platform-jobs.md): the admin console has no portal
 * accounts and doesn't reach the portal's mail, object store, Redis or sessions, so it writes a job
 * into `platform_jobs` and this worker does it with the portal's own services, as the platform
 * area's routes do, and writes the outcome back. Every change lands in the audit trail of the
 * organisation it touched (`operator.<action>`), or in the platform's, naming the operator by the
 * email the console gave; no actor id, since the operator has no portal account.
 */
import { Handler, JobLog, JobRefused, KEEP, LOCK, LONG, PlatformJob, PlatformJobDeps } from "./platform-jobs/common.js";
import { accountJobs } from "./platform-jobs/account-jobs.js";
import { signupJobs } from "./platform-jobs/signup-jobs.js";
import { switchJobs } from "./platform-jobs/switch-jobs.js";
import { debugIgnored } from "../logging/ignored.js";

export { JobRefused, type PlatformJob, type PlatformJobDeps } from "./platform-jobs/common.js";

/** Every kind of job, in the order the console lists them: the accounts' first, then the switch's and the sign-ups'. */
const kinds: Record<string, Handler> = { ...accountJobs, ...switchJobs, ...signupJobs };

export const PLATFORM_JOB_KINDS = Object.keys(kinds);

/** Why a job failed, as its `error` code and `error_detail` sentence. */
function failureOf(err: unknown): { code: string; detail: string } {
  if (err instanceof JobRefused || err instanceof HttpError) return { code: err.code, detail: err.message };
  if (err instanceof z.ZodError)
    return {
      code: "validation_failed",
      detail: err.issues.map((i) => `${i.path.join(".") || "payload"}: ${i.message}`).join("; "),
    };
  return { code: "internal", detail: "the portal could not do this job; its log has the details" };
}

/** Runs the console's platform jobs one at a time, each with its kind and id in the log context, and writes the outcome back. */
export class PlatformJobRunner {
  private running = false;
  private loop: Promise<void> | null = null;
  private wake: (() => void) | null = null;
  private listening: { unlisten(): Promise<void> } | null = null;
  /** Settles once the runner listens for new jobs (or gave up and polls): what a test waits for, not a time (ADR 0518). */
  whenListening: Promise<unknown> = Promise.resolve();
  private sweptAt = 0;

  constructor(private readonly deps: PlatformJobDeps) {}

  start(): void {
    this.running = true;
    // A new job wakes the loop at once (the insert trigger notifies); without it, it looks every few seconds.
    this.whenListening = this.deps.sql
      .listen("platform_jobs", () => this.wake?.())
      .then((l) => (this.listening = l))
      .catch((err: unknown) => this.deps.log.warn({ err }, "platform jobs: listening failed, polling only"));
    this.loop = (async () => {
      while (this.running) {
        let worked = false;
        try {
          worked = await this.processNext();
        } catch (err) {
          this.deps.log.error({ err }, "platform job error");
        }
        if (!worked && this.running) {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, this.deps.pollMs ?? 5000);
            this.wake = () => {
              clearTimeout(timer);
              resolve();
            };
          });
          this.wake = null;
        }
      }
    })();
  }

  async stop(): Promise<void> {
    this.running = false;
    this.wake?.();
    await this.loop;
    await this.listening
      ?.unlisten()
      .catch(debugIgnored("ops.unlisten", "unlistening fails once the database connection is gone"));
  }

  /** Takes the next queued job and does it; false when none was waiting. */
  async processNext(): Promise<boolean> {
    const { sql } = this.deps;
    await this.sweep();
    const [job] = await sql<PlatformJob[]>`
      update platform_jobs j set status = 'running', started_at = now(), locked_until = now() + (case j.kind ${sql.unsafe(
        Object.entries(LONG)
          .map(([k, v]) => `when '${k}' then interval '${v}'`)
          .join(" "),
      )} else ${LOCK}::interval end)
      where j.id = (select id from platform_jobs where status = 'queued' order by created_at limit 1 for update skip locked)
      returning j.id, j.kind, j.payload, j.blob, j.requested_by
    `;
    if (!job) return false;
    // Every line of the job names it (ADR 0667): `platform.<kind>` and its id.
    await withLogContext({ job: { kind: `platform.${job.kind}`, id: job.id } }, () => this.run(job));
    return true;
  }

  private async run(job: PlatformJob): Promise<void> {
    const { sql } = this.deps;
    const details = (more: Record<string, unknown> = {}) => ({ operator: job.requestedBy, job: job.id, ...more });
    const log: JobLog = {
      org: (tenantId, action, target, more) =>
        withTenant(sql, { tenantId }, (tx) =>
          audit(tx, { tenantId, actorId: null, action: `operator.${action}`, target, details: details(more) }),
        ),
      platform: (action, target, more) =>
        platformAudit(sql, { actorId: null, action: `platform.${action}`, target, details: details(more) }),
    };
    const handler = Object.hasOwn(kinds, job.kind) ? kinds[job.kind] : undefined;
    try {
      if (!handler) throw new JobRefused("unknown_kind", `this portal doesn't know jobs of the kind ${job.kind}`);
      const result = await handler(job, this.deps, log);
      await sql`
        update platform_jobs set status = 'done', result = ${sql.json(result as never)}, blob = null, locked_until = null, finished_at = now()
        where id = ${job.id}`;
    } catch (err) {
      const { code, detail } = failureOf(err);
      if (code === "internal") this.deps.log.error({ err, job: job.id, kind: job.kind }, "platform job failed");
      await sql`
        update platform_jobs set status = 'failed', error = ${code}, error_detail = ${detail}, blob = null, locked_until = null, finished_at = now()
        where id = ${job.id}`;
    }
    await sql`select pg_notify('platform_jobs_done', ${job.id})`;
  }

  /** Jobs whose run was cut off fail (an email or an erasure must not happen twice); old finished ones go. Once a minute. */
  private async sweep(): Promise<void> {
    if (Date.now() - this.sweptAt < 60_000) return;
    this.sweptAt = Date.now();
    const { sql } = this.deps;
    await sql`
      update platform_jobs set status = 'failed', error = 'interrupted', error_detail = 'the portal stopped while doing this job; look at the outcome and ask again if needed',
        blob = null, locked_until = null, finished_at = now()
      where status = 'running' and locked_until < now()`;
    await sql`delete from platform_jobs where finished_at < now() - ${KEEP}::interval`;
  }
}

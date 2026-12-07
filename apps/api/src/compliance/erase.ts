/**
 * Erasing a person (GDPR Art. 17): a membership, an account with what it holds, and an organisation again after a
 * restore brought it back (ADR 0316, 0330). Each in one transaction, written to the erasure log.
 */
import type { Redis } from "ioredis";
import type { ErasureResult } from "@academy/contracts";
import { isLastAdmin, withTenant, type Sql } from "../db/client.js";
import { consoleTickets } from "../db/console-schema.js";
import { HttpError } from "../errors.js";
import { appendEvent } from "../events/outbox.js";
import { REVOKE_FOREVER, revokeTokens } from "../auth/plugin.js";
import type { CollabServer } from "../collab/server.js";
import type { IdentityDirectory } from "../cells/identities.js";
import type { ObjectStore } from "../storage/store.js";
import { reindexCourse } from "../ai/knowledge.js";
import { fileTicket, type TicketDeps } from "../modules/tickets/routes.js";
import { audit } from "./audit.js";
import { eraseUser, mentoringWorkspacesOf, scrubOutbox } from "./privacy.js";
import { eraseHrData } from "../hr/privacy.js";
import type { Keyring } from "../crypto/keyring.js";
import { endLikenessOfErased } from "../policy/likeness-erasure.js";
import { deleteErasedFiles, eraseAccountContent, membershipFiles, queueErasedFiles } from "./erasure-files.js";
import { purgeTrashOfAccount, showTrash } from "../trash/trash.js";
import { logErasure, missingErasures, saveErasureLog, type ErasureEntry } from "./erasure-log.js";
import { archiveAccountRecords } from "./accounting-archive.js";
import type { Mailer } from "../mail/mailer.js";
import type { Config } from "../config.js";
import type { CellDirectory } from "../cells/directory.js";

/** What the erasures need: the database, Redis, live editing, the directories, the store and the log's file. */
export interface EraseDeps {
  sql: Sql;
  redis: Redis;
  collab: CollabServer;
  identities: IdentityDirectory;
  store: ObjectStore;
  /** Opens the consent register: a person shown who is erased ends their consent (ADR 0315). */
  keyring?: Keyring;
  /** The copy of the erasure log outside the database (ERASURE_LOG_FILE, ADR 0316); none is kept without it. */
  erasureLogFile?: string;
  /**
   * What erasing an organisation again after a restore needs besides (ADR 0330); without them its platform job is
   * queued.
   */
  mailer?: Mailer;
  config?: Config;
  directory?: CellDirectory;
  log?: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
}

/** An organisation keeps at least one administrator (enforced by the database at commit). */
export const lastAdmin = (err: unknown): never => {
  if (isLastAdmin(err))
    throw new HttpError(
      409,
      "last_admin",
      "an organisation needs at least one global administrator; make someone else a global administrator first",
    );
  throw err;
};

/** The erasure log's file up to date, best effort: the next save (every ten minutes) catches up. */
async function keepLog(deps: Pick<EraseDeps, "sql" | "erasureLogFile" | "log">): Promise<void> {
  if (!deps.erasureLogFile) return;
  await saveErasureLog(deps.sql, deps.erasureLogFile).catch((err: unknown) =>
    deps.log?.error({ err }, "the erasure log's file could not be written"),
  );
}

/**
 * Erases one membership (GDPR Art. 17): the person's data in the organisation goes, the row
 * stays pseudonymised as the author of what they made, their sessions there end. `self`: the
 * person deleted their own account; no actor id for the platform's team in the admin console
 * (ADR 0262), whose staff have no portal account. `replay`: the entry of an erasure a restore
 * undid (ADR 0316), run again under its own id.
 *
 * It reaches the end (ADR 0316): the files the person stored are queued in the same transaction
 * and deleted right after it, the AI mentor's index of the courses where they asked live
 * questions is built again without them, and the erasure is written to the erasure log.
 */
export async function eraseMembership(
  deps: EraseDeps,
  tenantId: string,
  userId: string,
  actor: { id: string | null; self?: boolean; replay?: ErasureEntry },
): Promise<ErasureResult> {
  const { sql } = deps;
  const { result, hubDocs, erasureId, courses } = await withTenant(sql, { tenantId }, async (tx) => {
    // Employment changes and proof imports lock the tenant before any person row.
    await tx`select id from tenants where id = ${tenantId} for update`;
    // What is in the trash goes with them too (ADR 0325, 0326): its files are named below, before their rows go.
    await showTrash(tx);
    const [target] = await tx<
      { erasedAt: Date | null; accountId: string | null; email: string }[]
    >`select erased_at, account_id, email from users where id = ${userId} for update`;
    if (!target) throw new HttpError(404, "not_found", "user not found");
    if (target.erasedAt) throw new HttpError(409, "already_erased", "this account has already been erased");
    // The person shown in a consent of the register: it ends, and their avatars and voices go at the providers
    // (ADR 0315).
    if (deps.keyring) await endLikenessOfErased(tx, deps.keyring, tenantId, target.email);
    // Live editors in their hubs are disconnected afterwards (membership is part of the erasure).
    const hubDocs = await tx<{ id: string }[]>`
      select d.id from collab_docs d join hub_members m on m.hub_id = d.hub_id where m.user_id = ${userId}
    `;
    // Their mentoring workspaces go with them; the files in them are removed afterwards.
    const workspaces = await mentoringWorkspacesOf(tx, userId);
    if (workspaces.length)
      hubDocs.push(
        ...(await tx<{ id: string }[]>`select id from collab_docs where mentoring_workspace_id in ${tx(workspaces)}`),
      );
    // Their files, named before the rows that name them go.
    const files = await membershipFiles(tx, tenantId, userId, workspaces);
    // The AI mentor's index of a course holds the live questions answered there (ai/knowledge.ts).
    const courses = (
      await tx<{ courseId: string }[]>`
      select distinct s.course_id from live_questions q join live_sessions s on s.id = q.session_id
      where q.author_id = ${userId} and s.course_id is not null`
    ).map((c) => c.courseId);
    const hrDeleted = await eraseHrData(tx, tenantId, userId, deps.identities);
    const deleted = { ...(await eraseUser(tx, userId)), ...hrDeleted };
    // Their questions are gone; so is every passage built from live questions there, until it is built again below.
    if (courses.length)
      deleted.knowledgeChunks = (
        await tx`delete from knowledge_chunks where kind = 'live_qa' and course_id in ${tx(courses)}`
      ).count;
    const erasureId = await logErasure(tx, {
      id: actor.replay?.id,
      erasedAt: actor.replay?.erasedAt,
      kind: "membership",
      tenantId,
      userId,
      accountId: target.accountId,
    });
    await queueErasedFiles(tx, erasureId, files);
    const details = { deleted, ...(actor.self ? { self: true } : {}), ...(actor.replay ? { afterRestore: true } : {}) };
    await audit(tx, { tenantId, actorId: actor.id, action: "user.erased", target: `user:${userId}`, details });
    await appendEvent(tx, tenantId, "user.erased", { userId }, `users/${userId}`);
    const result: ErasureResult = { userId, erasedAt: new Date().toISOString(), deleted };
    return { result, hubDocs, erasureId, courses };
  }).catch(lastAdmin);
  await scrubOutbox(sql, tenantId, userId);
  // Rows the application role may not delete: the reply addresses of tickets (the console's, its ADR
  // 0004), a vault re-sealing or a move into the platform's memory still queued (ADR 0352).
  if (await consoleTickets(sql)) await sql`select platform.tickets_erase_membership(${userId})`;
  await sql`delete from companion_vault_pending where user_id = ${userId}`;
  await sql`delete from companion_merge_pending where user_id = ${userId}`;
  await deleteErasedFiles(deps, { erasureId });
  for (const courseId of courses) {
    await reindexCourse(sql, tenantId, courseId).catch((err: unknown) =>
      deps.log?.error({ err, courseId }, "indexing a course again after an erasure failed"),
    );
  }
  await deps.identities.removeUser(userId);
  await revokeTokens(deps.redis, userId, REVOKE_FOREVER);
  deps.collab.revoke(hubDocs.map((d) => d.id));
  await keepLog(deps);
  return result;
}

/**
 * Deletes an account with what it holds beyond its memberships (ADR 0316): its personal courses
 * with their media, its lab projects, the tickets it reported, by cascade, and their files from the
 * store. `ifUnused`: only when no organisation and no platform role needs it any more. Returns
 * whether it went. Runs on the owner connection; the account is written to the erasure log. Its paid
 * course requests and purchases of course features go to the accounting archive first (ADR 0324): they are invoices the
 * platform keeps seven years.
 */
export async function eraseAccount(
  deps: Pick<EraseDeps, "sql" | "store" | "erasureLogFile" | "log">,
  accountId: string,
  opts: { ifUnused?: boolean; replay?: ErasureEntry } = {},
): Promise<boolean> {
  const erasureId = await deps.sql.begin(async (tx) => {
    // First the organisations whose erasure takes a row this changes, or this account itself, after the tenant row
    // and before the account's tickets: the plans the account ordered (their created_by goes), its paid course
    // requests (both archive them), and the account's own and last organisation (their erasure deletes the account
    // or empties its last_tenant_id in the cascade). Locked before the account's tickets, as that erasure locks the
    // tenant row first (ADR 0315, lock order), and before the account, as an email or name change locks its
    // organisations before it. FOR KEY SHARE waits for, and holds up, only a FOR UPDATE of those rows or their
    // DELETE: an organisation's erasure, and its writers that lock it FOR UPDATE (an HR sync, say), while this runs.
    await tx`select id from tenants where id in (
      select tenant_id from organisation_subscriptions where created_by = ${accountId}
      union select tenant_id from course_orders where account_id = ${accountId} and pay = 'money' and paid_at is not null
      union select tenant_id from accounts where id = ${accountId}
      union select last_tenant_id from accounts where id = ${accountId}
    ) order by id for key share`;
    const [account] = await tx`select id from accounts where id = ${accountId} for update`;
    if (!account) return null;
    if (opts.ifUnused) {
      const [used] = await tx`select 1 from users where account_id = ${accountId} limit 1`;
      if (used) return null;
    }
    // Trainer removal in the console takes the designation before revoking its memberships (ADR 0315).
    await tx`select account_id from creative_trainers where account_id = ${accountId} for update`;
    const files = await eraseAccountContent(tx, accountId);
    await archiveAccountRecords(tx, accountId);
    // Its trash goes at once (ADR 0325): the text of its posts there, and of its posts in a moderator's.
    await purgeTrashOfAccount(tx, accountId);
    await tx`delete from accounts where id = ${accountId}`;
    const id = await logErasure(tx, {
      id: opts.replay?.id,
      erasedAt: opts.replay?.erasedAt,
      kind: "account",
      accountId,
    });
    await queueErasedFiles(tx, id, files);
    return id;
  });
  if (!erasureId) return false;
  await deleteErasedFiles(deps, { erasureId });
  await keepLog(deps);
  return true;
}

/** Deletes an account nothing needs any more: no organisation, not running the platform. */
export async function dropAccountIfUnused(
  deps: Pick<EraseDeps, "sql" | "store" | "erasureLogFile" | "log">,
  accountId: string,
): Promise<boolean> {
  return eraseAccount(deps, accountId, { ifUnused: true });
}

/**
 * The error's code for the console's view of the replays (ADR 0330): the portal's refusal, a database error's
 * class, or `internal`; never its text.
 */
function replayError(err: unknown): string {
  const raw =
    err instanceof HttpError
      ? err.code
      : typeof (err as { code?: unknown } | null)?.code === "string"
        ? `db_${(err as { code: string }).code}`
        : "internal";
  const code = raw.toLowerCase();
  return /^[a-z0-9_]{1,64}$/.test(code) ? code : "internal";
}

/** Who an erased organisation's job is from in `platform_jobs.requested_by`: the portal itself, no operator. */
export const REPLAY_REQUESTER = "portal (erasure log)";

/**
 * Erases an organisation again after a restore (ADR 0330); null when these deps lack something, so the platform
 * job does it.
 */
async function organisationEraser(deps: EraseDeps): Promise<((entry: ErasureEntry) => Promise<unknown>) | null> {
  if (!deps.mailer || !deps.config || !deps.directory || !deps.keyring) return null;
  const { eraseOrganisation } = await import("../modules/organisation/erasure.js");
  const log = deps.log;
  const org = {
    sql: deps.sql,
    redis: deps.redis,
    mailer: deps.mailer,
    keyring: deps.keyring,
    store: deps.store,
    identities: deps.identities,
    directory: deps.directory,
    config: deps.erasureLogFile ? { ...deps.config, erasureLogFile: deps.erasureLogFile } : deps.config,
    log: {
      info: () => {},
      warn: (o: unknown, m?: string) => log?.warn(o, m),
      error: (o: unknown, m?: string) => log?.error(o, m),
    },
  };
  return (entry) => eraseOrganisation(org, entry.tenantId!, { replay: entry });
}

/**
 * Runs the erasures again that a restore undid (ADR 0316): those in the erasure log's file that the
 * database doesn't know, oldest first. A membership still there is erased again, an account still
 * there deleted again, an organisation still there erased again (ADR 0330: the same path as the
 * platform job, its accounting records kept; when these deps can't erase it, the job is queued); one
 * the restored database never had, or already erased, is only noted. What fails stays missing and is
 * tried again by the API's maintenance work; the caller tells the platform's team. Where each stands
 * is kept in `erasure_replays` for the console, ids and codes only.
 */
export async function replayErasures(
  deps: EraseDeps,
): Promise<{ replayed: number; failed: string[]; queued: string[] }> {
  if (!deps.erasureLogFile) return { replayed: 0, failed: [], queued: [] };
  const { sql } = deps;
  const missing = await missingErasures(sql, deps.erasureLogFile);
  // Entries back in the log are done; an organisation's job still on its way is left to it.
  await sql`delete from erasure_replays where not (erasure_id = any(${missing.map((e) => e.id)}::uuid[]))`;
  const running = new Set(
    (
      await sql<{ erasureId: string }[]>`
    select r.erasure_id from erasure_replays r join platform_jobs j on j.id = r.job_id
    where r.status = 'queued' and j.status in ('queued', 'running')`
    ).map((r) => r.erasureId),
  );
  const todo = missing.filter((e) => !running.has(e.id));
  for (const e of todo) {
    await sql`insert into erasure_replays (erasure_id, kind, status) values (${e.id}, ${e.kind}, 'pending')
      on conflict (erasure_id) do update set status = 'pending'`;
  }
  const eraseOrg = todo.some((e) => e.kind === "organisation") ? await organisationEraser(deps) : null;
  let replayed = 0;
  const failed: string[] = [];
  const queued: string[] = [];
  for (const e of todo) {
    try {
      if (e.kind === "membership") {
        const [user] = await sql<
          { erasedAt: Date | null; tenantId: string }[]
        >`select erased_at, tenant_id from users where id = ${e.userId}`;
        if (user && !user.erasedAt) await eraseMembership(deps, user.tenantId, e.userId!, { id: null, replay: e });
        else await sql.begin((tx) => logErasure(tx, e));
      } else if (e.kind === "account") {
        if (!(await eraseAccount(deps, e.accountId!, { replay: e }))) await sql.begin((tx) => logErasure(tx, e));
      } else {
        const [tenant] = await sql`select 1 from tenants where id = ${e.tenantId}`;
        if (!tenant) await sql.begin((tx) => logErasure(tx, e));
        else if (eraseOrg) await eraseOrg(e);
        else {
          // The platform job erases it with the portal's services; it checks the entry against the file again.
          const [job] = await sql<{ id: string }[]>`
            insert into platform_jobs (kind, payload, requested_by)
            values ('erase_organisation', ${sql.json({ tenantId: e.tenantId, replay: e.id })}, ${REPLAY_REQUESTER}) returning id`;
          await sql`update erasure_replays set status = 'queued', job_id = ${job!.id}, attempts = attempts + 1, last_tried_at = now(),
            next_try_at = now() + interval '10 minutes', error = null where erasure_id = ${e.id}`;
          queued.push(e.id);
          continue;
        }
      }
      await sql`delete from erasure_replays where erasure_id = ${e.id}`;
      replayed++;
    } catch (err) {
      failed.push(e.id);
      await sql`update erasure_replays set status = 'failed', attempts = attempts + 1, last_tried_at = now(),
        next_try_at = now() + least(attempts + 1, 12) * interval '5 minutes', error = ${replayError(err)} where erasure_id = ${e.id}`.catch(
        (e2: unknown) => deps.log?.error({ err: e2 }, "an erasure's replay status could not be kept"),
      );
      deps.log?.error({ err, erasure: e.id }, "an erasure could not be run again after a restore");
    }
  }
  if (todo.length) {
    deps.log?.warn({ replayed, failed: failed.length, queued: queued.length }, "erasures run again after a restore");
    await keepLog(deps);
  }
  return { replayed, failed, queued };
}

/**
 * The replays that are due again (the API's maintenance work, every ten minutes): one that failed and
 * whose pause is over or that the console set due again ("Retry now"), or an organisation's job that
 * ended without bringing its entry back. Runs every missing erasure again from the file, as at a
 * start; null when none is due.
 */
export async function replayDueErasures(deps: EraseDeps): Promise<Awaited<ReturnType<typeof replayErasures>> | null> {
  const [due] = await deps.sql`
    select 1 from erasure_replays r left join platform_jobs j on j.id = r.job_id
    where r.next_try_at <= now() and (r.status in ('pending', 'failed') or j.id is null or j.status in ('done', 'failed')) limit 1`;
  return due ? replayErasures(deps) : null;
}

/**
 * Tells the platform's team of erasures a restore undid that could not be run again, or that went to
 * the platform job (ids only), once per erasure: the console's Data protection → Stuck deletions shows
 * where each stands.
 */
export async function alertFailedReplays(deps: TicketDeps, failed: string[], queued: string[] = []): Promise<void> {
  const ids = [...failed, ...queued];
  if (!ids.length) return;
  const { sql } = deps;
  const fresh = new Set(
    (
      await sql<{ erasureId: string }[]>`
    select erasure_id from erasure_replays where erasure_id in ${sql(ids)} and ticket_id is null`
    ).map((r) => r.erasureId),
  );
  const newFailed = failed.filter((id) => fresh.has(id));
  const newQueued = queued.filter((id) => fresh.has(id));
  if (!newFailed.length && !newQueued.length) return;
  const list = (xs: string[]) => `${xs.slice(0, 20).join(", ")}${xs.length > 20 ? ", …" : ""}`;
  const { id } = await fileTicket(deps, {
    tenantId: null,
    reporterAccountId: null,
    reporterUserId: null,
    reporterName: "Erasure",
    queue: "platform",
    subject: newFailed.length
      ? `${newFailed.length} erasure${newFailed.length === 1 ? "" : "s"} could not be run again after a restore`
      : `${newQueued.length} erased organisation${newQueued.length === 1 ? "" : "s"} to erase again after a restore`,
    category: "server",
    priority: "urgent",
    body:
      "After a restore the portal runs again the erasures the restored database doesn't have." +
      (newFailed.length
        ? ` ${newFailed.length} failed (erasure log entries ${list(newFailed)}). The API's log says why;` +
          " they are tried again every few minutes, or at once with `node dist/compliance/erasure-log-cli.js replay`."
        : "") +
      (newQueued.length
        ? ` ${newQueued.length} erased organisation${newQueued.length === 1 ? " was" : "s were"} handed to the platform job erase_organisation` +
          ` (erasure log entries ${list(newQueued)}).`
        : "") +
      " The admin console shows where each stands under Data protection → Stuck deletions.",
    context: { page: `${deps.config.adminConsoleUrl}/privacy/erasures` },
  });
  await sql`update erasure_replays set ticket_id = ${id} where erasure_id in ${sql([...newFailed, ...newQueued])}`;
}

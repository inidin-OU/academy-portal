import type { Sql, Tx } from "../db/client.js";
import { consoleTickets } from "../db/console-schema.js";
import { syncPrefix } from "../companion/sync-relay.js";
import type { ObjectStore } from "../storage/store.js";
import { fileTicket, type TicketDeps } from "../modules/tickets/routes.js";
import { courseFileKeys } from "./course-files.js";

/**
 * The files of an erased person (ADR 0316). An erasure collects their keys before the rows
 * that name them go, queues them in its own transaction (erasure_file_cleanup) and deletes them
 * right after it; what the store refuses is tried again by the API's maintenance work, and the
 * platform's team gets a ticket after five failed attempts.
 */

const U = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** The only keys an erasure deletes: a person's or a deleted course's own folder, or one file of theirs; one item the trash deletes for good (ADR 0326). */
const ERASABLE = new RegExp(
  `^(?:(?:avatars|external-evidence|assignments|mentoring-files|covers|course-files|lesson-pictures|videos|presentations|diagrams|scorm|learning-packages)/${U}/${U}` +
    `|(?:live-files|course-files|mentoring-files|assignments)/${U}/${U}/${U}|translations/${U}/${U}|lab-states/${U}|tickets/${U}` +
    // One episode of a course's audio version (ADR 0438): in the platform's cache (personal courses) or an organisation's.
    String.raw`|course-audio/(?:platform|${U})/[0-9a-f]{64}\.mp3)$`,
  "i",
);
export const erasableKey = (key: string) => ERASABLE.test(key);

/** Attempts before the platform's team hears of a file that won't go. */
export const ALERT_AFTER = 5;

/**
 * What a membership stored in the organisation, read in the erasure's transaction before
 * `eraseUser` deletes the rows: the folders keyed by the person (photo, proofs of external training,
 * assignment files), their mentoring workspaces' files, the saved states of their own lab projects
 * and the files they shared in live sessions (like their chat messages, these go with them).
 */
export async function membershipFiles(
  tx: Tx,
  tenantId: string,
  userId: string,
  workspaces: string[],
): Promise<string[]> {
  const keys = [
    `avatars/${tenantId}/${userId}`,
    `external-evidence/${tenantId}/${userId}`,
    `assignments/${tenantId}/${userId}`,
    ...workspaces.map((w) => `mentoring-files/${tenantId}/${w}`),
  ];
  const projects = await tx<{ id: string }[]>`select id from lab_projects where owner_id = ${userId}`;
  keys.push(...projects.map((p) => `lab-states/${p.id}`));
  const shared = await tx<
    { storageKey: string }[]
  >`select storage_key from live_session_files where uploaded_by = ${userId}`;
  keys.push(...shared.map((f) => f.storageKey));
  return keys;
}

/**
 * What an account holds beyond its memberships, read before the account is deleted (its rows go by
 * cascade): the saved states of its own lab projects, the attachments of the tickets it reported,
 * and its personal courses (ADR 0251) with their covers, handouts, lesson pictures, videos, slides, diagrams and
 * packages. The media rows only those courses use are deleted here too; the cascade would leave them
 * without a course. Runs on the owner connection.
 */
export async function eraseAccountContent(tx: Tx, accountId: string): Promise<string[]> {
  const keys: string[] = [];
  const projects = await tx<{ id: string }[]>`select id from lab_projects where account_id = ${accountId}`;
  keys.push(...projects.map((p) => `lab-states/${p.id}`));
  // Its tickets are the console's (its ADR 0004): erased there; the ids of those with files come back.
  const [erased] = (await consoleTickets(tx))
    ? await tx<{ ids: string[] }[]>`select platform.tickets_erase_account(${accountId}) as ids`
    : [];
  const tickets = (erased?.ids ?? []).map((id) => ({ id }));
  // The learning app's synced vault (ADR 0389): its rows go by cascade, its blobs here.
  const syncs = await tx<{ id: string }[]>`select id from app_sync_vaults where account_id = ${accountId}`;
  keys.push(...syncs.map((v) => syncPrefix(v.id)));
  keys.push(...tickets.map((t) => `tickets/${t.id}`));

  const courses = await tx<
    { id: string; tenantId: string }[]
  >`select id, tenant_id from courses where owner_account_id = ${accountId}`;
  if (!courses.length) return keys;
  const ids = courses.map((c) => c.id);
  const los = tx`select lo.id, lo.content from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id in ${tx(ids)}`;
  // Used by a course that isn't one of these: it stays.
  const elsewhere = (field: string, id: string) => tx`
    exists (select 1 from learning_objects lo2 join course_modules m2 on m2.id = lo2.module_id join courses c2 on c2.id = m2.course_id
      where c2.owner_account_id is distinct from ${accountId} and lo2.content ->> ${field} = ${tx.unsafe(id)}::text)`;

  const videos = await tx<{ id: string; tenantId: string }[]>`
    delete from video_assets v where v.id in (
      select v2.id from video_assets v2 join (${los}) l on v2.learning_object_id = l.id or l.content ->> 'videoAssetId' = v2.id::text
    ) and not ${elsewhere("videoAssetId", "v.id")}
    returning v.id, v.tenant_id`;
  keys.push(...videos.map((v) => `videos/${v.tenantId}/${v.id}`));
  const slides = await tx<{ id: string; tenantId: string }[]>`
    delete from presentations p where p.id::text in (select l.content ->> 'presentationId' from (${los}) l)
      and not ${elsewhere("presentationId", "p.id")}
    returning p.id, p.tenant_id`;
  keys.push(...slides.map((p) => `presentations/${p.tenantId}/${p.id}`));
  const diagrams = await tx<{ id: string; tenantId: string }[]>`
    delete from diagrams d where d.id::text in (select l.content ->> 'diagramId' from (${los}) l)
      and not ${elsewhere("diagramId", "d.id")}
    returning d.id, d.tenant_id`;
  keys.push(...diagrams.map((d) => `diagrams/${d.tenantId}/${d.id}`));
  await tx`delete from whiteboards w where w.id::text in (select l.content ->> 'whiteboardId' from (${los}) l)
    and not ${elsewhere("whiteboardId", "w.id")}`;
  // Their folders, packages, handed-in files and audio versions (shared with a course deleted from the trash).
  keys.push(...(await courseFileKeys(tx, courses)));
  return keys;
}

/** Queues the keys in the erasure's transaction. Works as the application role too (insert only). */
export async function queueErasedFiles(tx: Tx, erasureId: string, keys: string[]): Promise<void> {
  const rows = [...new Set(keys)].filter(erasableKey).map((k) => ({ objectKey: k, erasureId }));
  for (let i = 0; i < rows.length; i += 500) {
    await tx`insert into erasure_file_cleanup ${tx(rows.slice(i, i + 500), "objectKey", "erasureId")} on conflict do nothing`;
  }
}

/**
 * Deletes queued files from the store: those of one erasure right after it, or every one due (the
 * maintenance work). A file the store refuses stays queued and is tried again later, less often
 * each time (at most hourly). Never throws for a file; returns how many went.
 */
export async function deleteErasedFiles(
  deps: { sql: Sql; store: ObjectStore },
  opts: { erasureId?: string; limit?: number } = {},
): Promise<number> {
  const { sql, store } = deps;
  let removed = 0;
  for (let i = 0; i < (opts.limit ?? 200); i++) {
    const found = await sql.begin(async (tx) => {
      const [job] = await tx<{ objectKey: string }[]>`
        select object_key from erasure_file_cleanup
        where retry_at <= now() ${opts.erasureId ? tx`and erasure_id = ${opts.erasureId}` : tx``}
        order by retry_at limit 1 for update skip locked`;
      if (!job) return false;
      try {
        if (!erasableKey(job.objectKey)) throw new Error("not a key an erasure may delete");
        await store.deletePrefix(job.objectKey);
        await tx`delete from erasure_file_cleanup where object_key = ${job.objectKey}`;
        removed++;
      } catch (err) {
        const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        await tx`update erasure_file_cleanup set attempts = attempts + 1, last_error = ${message}, last_tried_at = now(),
          retry_at = now() + least(attempts + 1, 12) * interval '5 minutes' where object_key = ${job.objectKey}`;
      }
      return true;
    });
    if (!found) break;
  }
  return removed;
}

/**
 * Files that failed five times or more and the platform's team hasn't heard of yet: one ticket for
 * all of them (the count and the last error; no names, keys hold ids only). Returns the ticket's id.
 */
export async function alertStuckErasedFiles(deps: TicketDeps): Promise<string | null> {
  const { sql } = deps;
  const stuck = await sql<{ objectKey: string; lastError: string | null }[]>`
    select object_key, last_error from erasure_file_cleanup where attempts >= ${ALERT_AFTER} and ticket_id is null order by queued_at limit 1000`;
  if (!stuck.length) return null;
  const { id } = await fileTicket(deps, {
    tenantId: null,
    reporterAccountId: null,
    reporterUserId: null,
    reporterName: "Erasure",
    queue: "platform",
    subject: `${stuck.length} file${stuck.length === 1 ? "" : "s"} of erased people could not be deleted`,
    category: "server",
    priority: "high",
    body:
      `The object store refused to delete ${stuck.length} file${stuck.length === 1 ? "" : "s"} of erased people, ${ALERT_AFTER} times or more` +
      ` (last error: ${stuck[0]!.lastError ?? "none"}). The portal keeps trying every hour. The keys are in the table erasure_file_cleanup;` +
      " once the store works again they go by themselves.",
    context: { page: `${deps.config.adminConsoleUrl}/server` },
  });
  await sql`update erasure_file_cleanup set ticket_id = ${id} where object_key in ${sql(stuck.map((s) => s.objectKey))}`;
  return id;
}

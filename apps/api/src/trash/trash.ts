// The trash: deleted items kept for a while, restored on request and deleted for good after their time.
import { TRASH_ORGANISATION_DAYS, TRASH_PERSON_DAYS, type TrashItemView, type TrashKind } from "@academy/contracts";
import { asSystem, withTenant, type Sql, type Tx } from "../db/client.js";
import { HttpError, notFound } from "../errors.js";
import { audit } from "../compliance/audit.js";
import { deleteErasedFiles, erasableKey } from "../compliance/erasure-files.js";
import { appendEvent } from "../events/outbox.js";
import { queueDeletion, queueVideoCopies } from "../integrations/provider-deletions.js";
import { assetPrefix, enqueueMediaJob } from "../media/pipeline.js";
import type { ObjectStore } from "../storage/store.js";
import { courseOfPart, coursePartFiles, restoreCoursePart, trashModuleItems } from "./course-parts.js";
import { purgeCourse } from "./course-whole.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * The trash for content (ADR 0325, 0326). Deleting content marks its row and puts it here instead
 * of deleting it: the person who deleted it (or whose it is) restores it for 30 days, the
 * organisation's administrators restore the organisation's content for 60 days, a person's own
 * content (Pro, community posts, notes, mentoring files, lab projects, Git repositories, Creative
 * Space drafts) only the person, for 30 days. After that the sweep deletes it for good through the
 * deletion it had before: its files in the store and its copies at providers (ADR 0315, 0316) go
 * only then, so a restore gets everything back. "Delete now" does the same at once. Accounts are
 * never in the trash.
 *
 * Organisation tables hide marked rows from the application role by a restrictive row policy
 * (migrations 0372, 0375): lists, search, learners, the AI's context and MCP never see them. Only
 * this module, an erasure and a person's own export switch that off for their transaction. Rows an
 * account owns outside any organisation, and Creative Space drafts, are also read on the owner
 * connection: those queries leave marked rows out themselves.
 */

const DAY = 86_400_000;

/** Lets this transaction see what is in the trash: the trash itself, an erasure, a person's own export. */
export async function showTrash(tx: Tx): Promise<void> {
  await tx`select set_config('app.trash', 'on', true)`;
}
async function hideTrash(tx: Tx): Promise<void> {
  await tx`select set_config('app.trash', '', true)`;
}
/** Runs `fn` seeing the trash, then hides it again: a reset of learners' progress reaches lessons in the trash too. */
export async function seeingTrash<T>(tx: Tx, fn: () => Promise<T>): Promise<T> {
  await showTrash(tx);
  try {
    return await fn();
  } finally {
    await hideTrash(tx);
  }
}

/** Kinds kept in an organisation's tables (tenant_id, row security). */
const TENANT_TABLES = {
  presentation: "presentations",
  video: "video_assets",
  whiteboard: "whiteboards",
  diagram: "diagrams",
  question_bank: "question_banks",
  slide_design: "slide_designs",
  note: "learner_notes",
  learning_object: "learning_objects",
  course_module: "course_modules",
  course_file: "course_files",
  collab_doc: "collab_docs",
  mentoring_file: "mentoring_files",
  live_file: "live_session_files",
  translation_document: "translation_documents",
  lab_project: "lab_projects",
  git_repo: "git_repos",
  course: "courses",
} as const satisfies Partial<Record<TrashKind, string>>;
export type TenantTrashKind = keyof typeof TENANT_TABLES;

/** An account's own tables outside any organisation (account_id, read on the owner connection). */
const ACCOUNT_TABLES = {
  pro_document: "pro_documents",
  pro_deck: "pro_decks",
  lab_project: "lab_projects",
  git_repo: "git_repos",
} as const satisfies Partial<Record<TrashKind, string>>;
export type AccountTrashKind = keyof typeof ACCOUNT_TABLES | "community_post";

interface TrashRow {
  id: string;
  kind: TrashKind;
  itemId: string;
  tenantId: string | null;
  accountId: string | null;
  scope: "organisation" | "personal";
  title: string;
  ownerUserId: string | null;
  deletedBy: string | null;
  deletedByAccount: string | null;
  deletedAt: Date;
  purgeAfter: Date;
}

export interface TrashDeps {
  sql: Sql;
  store: ObjectStore;
}

const daysOf = (scope: "organisation" | "personal") =>
  scope === "organisation" ? TRASH_ORGANISATION_DAYS : TRASH_PERSON_DAYS;

/**
 * Moves an organisation's item, or a member's own item, to the trash in the caller's transaction
 * (after its checks). `organisation`: its administrators can restore it for 60 days; `personal`:
 * only the person (whose it is, or who deleted it), for 30 days. A section takes its lessons along
 * (course-parts.ts). Answers whether it was marked.
 */
export async function trashInOrganisation(
  tx: Tx,
  input: {
    tenantId: string;
    kind: TenantTrashKind;
    itemId: string;
    title: string;
    ownerUserId: string | null;
    /** Null: removed on a decision of the platform (ADR 0332). */ deletedBy: string | null;
    scope: "organisation" | "personal";
  },
): Promise<boolean> {
  await showTrash(tx);
  const marked = await tx.unsafe(
    `update ${TENANT_TABLES[input.kind]} set trashed_at = now() where id = $1 and trashed_at is null`,
    [input.itemId],
  );
  if (marked.count) {
    if (input.kind === "course_module") await trashModuleItems(tx, input.itemId);
    await tx`
      insert into trash_items (kind, item_id, tenant_id, scope, title, owner_user_id, deleted_by, purge_after)
      values (${input.kind}, ${input.itemId}, ${input.tenantId}, ${input.scope}, ${input.title.slice(0, 300)}, ${input.ownerUserId}, ${input.deletedBy},
        now() + make_interval(days => ${daysOf(input.scope)}))
      on conflict (kind, item_id) do nothing`;
  }
  await hideTrash(tx);
  return marked.count > 0;
}

/**
 * Moves an account's own item to the trash (on the owner connection): a Pro document or deck, a lab
 * project or Git repository of the account, or a community post (its `deleted_at` hides it; its
 * text stays until it is deleted for good). Only the account that deleted it restores it, for 30 days.
 */
export async function trashForAccount(
  tx: Tx | Sql,
  input: { accountId: string; kind: AccountTrashKind; itemId: string; title: string },
): Promise<boolean> {
  const marked =
    input.kind === "community_post"
      ? await tx`update community_posts set deleted_at = now() where id = ${input.itemId} and deleted_at is null`
      : await tx.unsafe(
          `update ${ACCOUNT_TABLES[input.kind]} set trashed_at = now() where id = $1 and account_id = $2 and trashed_at is null`,
          [input.itemId, input.accountId],
        );
  if (!marked.count) return false;
  await tx`
    insert into trash_items (kind, item_id, account_id, scope, title, deleted_by_account, purge_after)
    values (${input.kind}, ${input.itemId}, ${input.accountId}, 'personal', ${input.title.slice(0, 300)}, ${input.accountId},
      now() + make_interval(days => ${TRASH_PERSON_DAYS}))
    on conflict (kind, item_id) do nothing`;
  return true;
}

/**
 * Moves a Creative Space draft to the trash, on the owner connection, after the caller's checks
 * (owner, revision). A draft is the person's own: in an organisation's space only they see it in
 * their trash (not the administrators), in a platform space it is their account's. `revision`
 * guards against a change since the checks. Answers whether it was marked.
 */
export async function trashCreativeDraft(
  sql: Sql,
  input: { artifactId: string; revision: number; title: string },
): Promise<boolean> {
  return sql.begin(async (tx) => {
    const [owner] = await tx<
      { spaceId: string; tenantId: string | null; userId: string | null; accountId: string | null }[]
    >`
      select a.space_id, s.tenant_id, m.user_id, m.account_id from creative_artifacts a join creative_spaces s on s.id = a.space_id
      join creative_members m on m.id = a.owner_id where a.id = ${input.artifactId}`;
    if (!owner) return false;
    const marked =
      await tx`update creative_artifacts set trashed_at = now() where id = ${input.artifactId} and revision = ${input.revision} and trashed_at is null`;
    if (!marked.count) return false;
    const title = input.title.slice(0, 300);
    if (owner.tenantId && owner.userId) {
      await tx`
        insert into trash_items (kind, item_id, tenant_id, scope, title, owner_user_id, deleted_by, purge_after)
        values ('creative_draft', ${input.artifactId}, ${owner.tenantId}, 'personal', ${title}, ${owner.userId}, ${owner.userId},
          now() + make_interval(days => ${TRASH_PERSON_DAYS}))
        on conflict (kind, item_id) do nothing`;
    } else if (owner.accountId) {
      await tx`
        insert into trash_items (kind, item_id, account_id, scope, title, deleted_by_account, purge_after)
        values ('creative_draft', ${input.artifactId}, ${owner.accountId}, 'personal', ${title}, ${owner.accountId},
          now() + make_interval(days => ${TRASH_PERSON_DAYS}))
        on conflict (kind, item_id) do nothing`;
    } else {
      throw new Error("a creative draft without an owner can't go to the trash");
    }
    return true;
  });
}

// ── Who sees what ──

/** The person looking at the trash. */
export interface TrashViewer {
  /** Their membership in the organisation of the session, if any. */
  tenantId: string | null;
  userId: string | null;
  accountId: string | null;
  /** Restores the organisation's content for 60 days (manageOrg, not paused). */
  admin: boolean;
  /** Teaches (makes the organisation's materials). */
  teach: boolean;
}

/**
 * Whether the person may restore an organisation item of this kind as its author: slide designs are
 * the administrators'; a group's document and a file shared in a live session whoever could delete
 * it (members of a group, participants); the rest whoever teaches.
 */
const mayAuthor = (v: TrashViewer, kind: TrashKind) =>
  kind === "slide_design" ? v.admin : kind === "collab_doc" || kind === "live_file" ? true : v.teach;

/** Until when this person may restore or delete the item; null: not at all. `asAdmin`: with the administrators' 60 days. */
function windowFor(v: TrashViewer, r: TrashRow, asAdmin = true): Date | null {
  const personal = new Date(Math.min(r.deletedAt.getTime() + TRASH_PERSON_DAYS * DAY, r.purgeAfter.getTime()));
  if (r.tenantId) {
    if (r.tenantId !== v.tenantId || !v.userId) return null;
    if (r.scope === "personal") return r.ownerUserId === v.userId || r.deletedBy === v.userId ? personal : null;
    if (v.admin && asAdmin) return r.purgeAfter;
    return (r.deletedBy === v.userId || r.ownerUserId === v.userId) && mayAuthor(v, r.kind) ? personal : null;
  }
  return r.accountId && r.accountId === v.accountId ? personal : null;
}

function view(
  v: TrashViewer,
  r: TrashRow & { deletedByName: string | null },
  until: Date,
  now = Date.now(),
): TrashItemView {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    scope: r.scope,
    deletedBy: r.deletedByName || null,
    deletedByMe: (!!v.userId && r.deletedBy === v.userId) || (!!v.accountId && r.deletedByAccount === v.accountId),
    deletedAt: r.deletedAt.toISOString(),
    restoreUntil: until.toISOString(),
    daysLeft: Math.max(0, Math.floor((until.getTime() - now) / DAY)),
    purgeAt: r.purgeAfter.toISOString(),
  };
}

/**
 * The person's own trash: what they deleted or what is theirs, in the organisation of the session
 * (for 30 days) and of their account. `organisation`: the administrators' view of the
 * organisation's content (for 60 days).
 */
export async function listTrash(sql: Sql, v: TrashViewer, which: "mine" | "organisation"): Promise<TrashItemView[]> {
  const rows: (TrashRow & { deletedByName: string | null })[] = [];
  if (v.tenantId && v.userId) {
    rows.push(
      ...(await withTenant(
        sql,
        { tenantId: v.tenantId },
        (tx) => tx<(TrashRow & { deletedByName: string | null })[]>`
      select t.*, u.name as deleted_by_name from trash_items t left join users u on u.id = t.deleted_by
      where t.purge_after > now() and not t.moderated and ${
        which === "organisation"
          ? tx`t.scope = 'organisation'`
          : tx`(t.owner_user_id = ${v.userId} or t.deleted_by = ${v.userId}) and t.deleted_at > now() - make_interval(days => ${TRASH_PERSON_DAYS})`
      }
      order by t.deleted_at desc limit 500`,
      )),
    );
  }
  if (which === "mine" && v.accountId) {
    rows.push(
      ...(await sql<(TrashRow & { deletedByName: string | null })[]>`
      select t.*, a.name as deleted_by_name from trash_items t left join accounts a on a.id = t.deleted_by_account
      where t.account_id = ${v.accountId} and t.tenant_id is null and t.purge_after > now() and not t.moderated
      order by t.deleted_at desc limit 500`),
    );
  }
  const out: TrashItemView[] = [];
  for (const r of rows) {
    // The administrators' view is theirs; a person's own view shows only their own window, also to an administrator.
    const until = which === "organisation" ? (v.admin ? r.purgeAfter : null) : windowFor(v, r, false);
    if (until && until.getTime() > Date.now()) out.push(view(v, r, until));
  }
  return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

async function loadFor(sql: Sql, v: TrashViewer, id: string): Promise<TrashRow> {
  // Content removed on a decision about a notice (ADR 0332) waits out its period unseen: nobody restores it.
  const [r] = await sql<TrashRow[]>`select * from trash_items where id = ${id} and not moderated`;
  const until = r ? windowFor(v, r) : null;
  if (!r || !until || until.getTime() <= Date.now()) throw notFound("item in the trash");
  return r;
}

const gone = () => new HttpError(404, "trash_gone", "it is no longer there");

// ── Restoring ──

/**
 * The entry first, then the item: the same order as deleting for good (purgeItem), so a restore and
 * a deletion at the same time wait for each other instead of deadlocking; the later one finds it gone.
 */
const takeEntry = async (tx: Tx, id: string) =>
  (await tx`select 1 from trash_items where id = ${id} for update`).length > 0;

/** Puts an item back where it was, if the person may (else 404). */
export async function restoreItem(sql: Sql, v: TrashViewer, id: string): Promise<void> {
  const r = await loadFor(sql, v, id);
  if (r.kind === "creative_draft") {
    // On the owner connection: a draft's access rules work with the Creative Space's own settings.
    const back = await sql.begin(async (tx) => {
      if (!(await takeEntry(tx, r.id))) return false;
      const [row] = await tx<
        { spaceId: string }[]
      >`update creative_artifacts set trashed_at = null where id = ${r.itemId} and trashed_at is not null returning space_id`;
      await tx`delete from trash_items where id = ${r.id}`;
      if (!row) return false;
      // Open rooms load the space's drafts again.
      const actor = v.userId ?? v.accountId;
      if (actor) {
        await tx`insert into creative_events (space_id, actor_id, type, data)
          values (${row.spaceId}, ${actor}, 'artifact.restored', jsonb_build_object('targetId', ${r.itemId}::text))`;
      }
      return true;
    });
    if (!back) throw gone();
    return;
  }
  if (r.tenantId) {
    const tenantId = r.tenantId;
    const kind = r.kind as TenantTrashKind;
    const back = await withTenant(sql, { tenantId }, async (tx) => {
      await showTrash(tx);
      // A mentoring workspace's rows are the two people's: the trash reaches them as an erasure does.
      await asSystem(tx);
      if (!(await takeEntry(tx, r.id))) return false;
      let ok: boolean;
      if (kind === "learning_object" || kind === "course_module") {
        const courseId = await restoreCoursePart(tx, kind, r.itemId);
        ok = !!courseId;
        if (courseId) await appendEvent(tx, tenantId, "course.updated", { courseId }, `courses/${courseId}`);
      } else {
        const [row] = await tx.unsafe<{ id: string }[]>(
          `update ${TENANT_TABLES[kind]} set trashed_at = null where id = $1 returning id`,
          [r.itemId],
        );
        ok = !!row;
      }
      await tx`delete from trash_items where id = ${r.id}`;
      if (!ok) return false;
      if (kind === "video") {
        // A recording still being processed when it was deleted is processed again.
        const [asset] = await tx<{ status: string }[]>`select status from video_assets where id = ${r.itemId}`;
        if (asset && (asset.status === "queued" || asset.status === "processing"))
          await enqueueMediaJob(tx, tenantId, r.itemId);
      }
      await audit(tx, {
        tenantId,
        actorId: v.userId,
        action: "trash.restored",
        target: `${r.kind}:${r.itemId}`,
        details: { admin: r.deletedBy !== v.userId && r.ownerUserId !== v.userId },
      });
      return true;
    });
    if (!back) throw gone();
    return;
  }
  const back = await sql.begin(async (tx) => {
    if (!(await takeEntry(tx, r.id))) return false;
    const done =
      r.kind === "community_post"
        ? await tx`update community_posts set deleted_at = null where id = ${r.itemId} and deleted_at is not null`
        : await tx.unsafe(
            `update ${ACCOUNT_TABLES[r.kind as keyof typeof ACCOUNT_TABLES]} set trashed_at = null where id = $1 and account_id = $2`,
            [r.itemId, r.accountId],
          );
    await tx`delete from trash_items where id = ${r.id}`;
    return done.count > 0;
  });
  if (!back) throw gone();
}

// ── Deleting for good ──

/** What each organisation kind leaves in the store, and what it holds at providers: deleted with it. */
async function purgeInOrganisation(tx: Tx, r: TrashRow): Promise<string[]> {
  const tenantId = r.tenantId!;
  switch (r.kind) {
    case "presentation": {
      // The presenter's context at LiveAvatar (the slides as its knowledge) goes with the presentation (ADR 0315).
      const [presenter] = await tx<
        { contextId: string | null }[]
      >`select context_id from presentation_presenters where presentation_id = ${r.itemId}`;
      if (presenter?.contextId) {
        await queueDeletion(tx, {
          tenantId,
          provider: "liveavatar",
          kind: "context",
          externalId: presenter.contextId,
          label: r.title,
          reason: "presentation_deleted",
          requestedBy: r.deletedBy,
        });
      }
      await tx`delete from presentations where id = ${r.itemId}`;
      return [`presentations/${tenantId}/${r.itemId}`];
    }
    case "video": {
      // An AI video goes at its provider too, as far as the provider's API allows (ADR 0315).
      await queueVideoCopies(tx, {
        tenantId,
        videoAssetId: r.itemId,
        label: r.title,
        reason: "video_deleted",
        requestedBy: r.deletedBy,
      });
      // Edited versions keep their own rendered file; they only forget where they came from.
      await tx`delete from video_assets where id = ${r.itemId}`;
      return [assetPrefix(tenantId, r.itemId)];
    }
    case "course":
      return purgeCourse(tx, tenantId, r.itemId);
    case "diagram":
      await tx`delete from diagrams where id = ${r.itemId}`;
      return [`diagrams/${tenantId}/${r.itemId}`];
    case "learning_object":
    case "course_module": {
      // A lesson's SCORM packages go with it (imported cmi5 and xAPI packages stay as evidence, ADR 0075); a section takes its lessons, and their entries here, along.
      const courseId = await courseOfPart(tx, r.kind, r.itemId);
      const keys = await coursePartFiles(tx, tenantId, r.kind, r.itemId);
      if (r.kind === "course_module") {
        await tx`delete from trash_items where kind = 'learning_object' and item_id in (select id from learning_objects where module_id = ${r.itemId})`;
        await tx`delete from course_modules where id = ${r.itemId}`;
      } else {
        await tx`delete from learning_objects where id = ${r.itemId}`;
      }
      if (courseId) await tx`update courses set updated_at = now() where id = ${courseId}`;
      return keys;
    }
    case "course_file":
    case "mentoring_file":
    case "live_file": {
      const [f] = await tx.unsafe<{ storageKey: string }[]>(
        `delete from ${TENANT_TABLES[r.kind]} where id = $1 returning storage_key`,
        [r.itemId],
      );
      return f ? [f.storageKey] : [];
    }
    case "translation_document":
      await tx`delete from translation_documents where id = ${r.itemId}`;
      return [`translations/${tenantId}/${r.itemId}`];
    case "lab_project":
      // Its saved states are encrypted archives in the store; its shared document goes by cascade.
      await tx`delete from lab_projects where id = ${r.itemId}`;
      return [`lab-states/${r.itemId}`];
    default:
      // A Git repository's folder on disk follows within the hour (GitServer.sweep), as after an erasure.
      await tx.unsafe(`delete from ${TENANT_TABLES[r.kind as TenantTrashKind]} where id = $1`, [r.itemId]);
      return [];
  }
}

/** An item on the owner connection, for good: an account's Pro document, deck, lab project or repository, a post's text and files, a Creative Space draft. */
async function purgeOnOwner(tx: Tx, r: Pick<TrashRow, "kind" | "itemId" | "accountId">): Promise<string[]> {
  if (r.kind === "community_post") {
    await purgePost(tx, r.itemId);
    return [];
  }
  if (r.kind === "creative_draft") {
    // Its files leave the store by creative_asset_cleanup (migration 0125).
    await tx`delete from creative_artifacts where id = ${r.itemId} and trashed_at is not null`;
    return [];
  }
  const table = ACCOUNT_TABLES[r.kind as keyof typeof ACCOUNT_TABLES];
  if (!table) return [];
  await tx.unsafe(`delete from ${table} where id = $1 and account_id = $2`, [r.itemId, r.accountId]);
  return r.kind === "lab_project" ? [`lab-states/${r.itemId}`] : [];
}

/** A deleted post keeps its place (answers may refer to it); its text, translations and files go. */
async function purgePost(tx: Tx, postId: string): Promise<void> {
  await tx`update community_posts set body = '', doc = null where id = ${postId} and deleted_at is not null`;
  await tx`delete from community_translations where post_id = ${postId}`;
  // Their files leave the store by community_file_cleanup (migration 0172).
  await tx`delete from community_files where post_id = ${postId}`;
}

async function queueFiles(tx: Tx, keys: string[]): Promise<string[]> {
  const queued = [...new Set(keys)].filter(erasableKey);
  if (queued.length)
    await tx`insert into erasure_file_cleanup ${tx(
      queued.map((objectKey) => ({ objectKey })),
      "objectKey",
    )} on conflict do nothing`;
  return queued;
}

/**
 * Deletes one item of the trash for good. Files the store refuses stay queued and are tried again (ADR 0316).
 * False when the entry was gone meanwhile (restored or deleted at the same time): nothing happened.
 */
export async function purgeItem(deps: TrashDeps, r: TrashRow, actorId: string | null): Promise<boolean> {
  const { sql } = deps;
  let files: string[] | null;
  if (r.tenantId && r.kind !== "creative_draft") {
    const tenantId = r.tenantId;
    files = await withTenant(sql, { tenantId }, async (tx) => {
      await showTrash(tx);
      await asSystem(tx);
      if (!(await takeEntry(tx, r.id))) return null;
      const keys = await purgeInOrganisation(tx, r);
      await tx`delete from trash_items where id = ${r.id}`;
      const queued = await queueFiles(tx, keys);
      await audit(tx, {
        tenantId,
        actorId,
        action: "trash.deleted",
        target: `${r.kind}:${r.itemId}`,
        details: { now: !!actorId },
      });
      return queued;
    });
  } else {
    files = await sql.begin(async (tx) => {
      if (!(await takeEntry(tx, r.id))) return null;
      const keys = await purgeOnOwner(tx, r);
      await tx`delete from trash_items where id = ${r.id}`;
      return queueFiles(tx, keys);
    });
  }
  if (!files) return false;
  if (files.length) await deleteErasedFiles(deps, { limit: files.length + 10 });
  return true;
}

/** "Delete now" from the trash, by someone who may restore it. */
export async function deleteNow(deps: TrashDeps, v: TrashViewer, id: string): Promise<void> {
  const r = await loadFor(deps.sql, v, id);
  if (!(await purgeItem(deps, r, v.userId ?? v.accountId))) throw gone();
}

/**
 * Entries whose item went another way (with an erasure, a deleted course, workspace or
 * organisation): nothing is left to restore, so they leave the lists. On the owner connection.
 */
export async function forgetGoneItems(sql: Sql | Tx): Promise<number> {
  let n = 0;
  for (const [kind, table] of Object.entries(TENANT_TABLES)) {
    n += (
      await sql.unsafe(
        `delete from trash_items t where t.kind = $1 and not exists (select 1 from ${table} x where x.id = t.item_id)`,
        [kind],
      )
    ).count;
  }
  n += (
    await sql`delete from trash_items t where t.kind = 'creative_draft' and not exists (select 1 from creative_artifacts x where x.id = t.item_id)`
  ).count;
  return n;
}

/** The sweep: everything whose time in the trash is over goes for good. Returns how many went. */
export async function sweepTrash(
  deps: TrashDeps & { log?: { error(obj: unknown, msg?: string): void } },
  limit = 200,
): Promise<number> {
  const due = await deps.sql<
    TrashRow[]
  >`select * from trash_items where purge_after <= now() order by purge_after limit ${limit}`;
  let gone = 0;
  for (const r of due) {
    try {
      if (await purgeItem(deps, r, null)) gone++;
    } catch (err) {
      deps.log?.error({ err, trashItem: r.id }, "deleting an item of the trash for good failed");
      // Tried again in an hour: one item that fails doesn't hold up the others behind it.
      await deps.sql`update trash_items set purge_after = now() + interval '1 hour' where id = ${r.id}`.catch(
        warnIgnored(
          "trash.purge-later",
          "an item whose deletion failed isn't moved back an hour: it is tried again at the next round",
        ),
      );
    }
  }
  try {
    await forgetGoneItems(deps.sql);
  } catch (err) {
    deps.log?.error({ err }, "tidying the trash failed");
  }
  return gone;
}

// ── Erasure takes the trash along ──

/**
 * An account is erased: what it has in the trash goes at once, and so does the text of its own
 * posts someone else (a moderator) has in theirs. Pro rows, lab projects, Git repositories and the
 * trash rows go with the account by cascade, its Creative Space drafts with its membership there
 * (migration 0375). Runs in the erasure's transaction on the owner connection.
 */
export async function purgeTrashOfAccount(tx: Tx, accountId: string): Promise<void> {
  const posts = await tx<{ id: string; itemId: string }[]>`
    select t.id, t.item_id from trash_items t where t.kind = 'community_post'
      and (t.account_id = ${accountId} or exists (select 1 from community_posts p where p.id = t.item_id and p.author_id = ${accountId}))`;
  for (const p of posts) {
    await purgePost(tx, p.itemId);
    await tx`delete from trash_items where id = ${p.id}`;
  }
}

/**
 * A membership is erased: its own items in the trash went with its rows (the erasure sees the
 * trash); their entries go too, and so do those of the files they shared in live sessions, which go
 * with them. The organisation's content they deleted stays the organisation's.
 */
export async function forgetTrashOfMember(tx: Tx, userId: string): Promise<number> {
  return (
    await tx`delete from trash_items where (scope = 'personal' or kind = 'live_file') and kind <> 'course' and owner_user_id = ${userId}`
  ).count;
}

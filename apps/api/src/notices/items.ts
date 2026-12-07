/** The reported items of notices: who is behind them, who may see them, and what a decision does to them. */
import { can, type NoticeEnteredKind, type NoticeItemKind } from "@academy/contracts";
import type { Claims } from "../auth/plugin.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { communityActor, visibleAreas } from "../community/access.js";
import { creativeActor, withCreative } from "../modules/creative/access.js";
import { learnerMaySee } from "../modules/presentations/load.js";
import type { Keyring } from "../crypto/keyring.js";
import { F_BODY } from "../inbox/inbox.js";
import { trashCreativeDraft, trashForAccount, trashInOrganisation, type TenantTrashKind } from "../trash/trash.js";

/*
 * The items a notice can be about (ADR 0332): for each kind, whose it is (the organisation
 * responsible, the person concerned, a name for it) and whether a person may see it. A notice can
 * only be filed about what its reporter sees: an id they can't see answers 404 as everywhere else,
 * so reporting can't be used to probe for content.
 */

/** A reported item as `resolveItem` finds it: its kind, owner, the person concerned and a label. */
export interface NoticeItem {
  kind: NoticeEnteredKind;
  id: string | null;
  /** The organisation responsible for it; null: the platform's own or a free learner's content. */
  tenantId: string | null;
  /** The platform's own organisation (the course factory's "Persönliche Akademie"): the platform decides. */
  platformOwned: boolean;
  affectedAccountId: string | null;
  affectedUserId: string | null;
  label: string;
  /** Where it is in the portal, for the people deciding. */
  link: string | null;
}

/** The account behind a membership, if it has one. */
const accountOf = async (sql: Sql, userId: string | null): Promise<string | null> => {
  if (!userId) return null;
  const [u] = await sql<{ accountId: string | null }[]>`select account_id from users where id = ${userId}`;
  return u?.accountId ?? null;
};

/** Whose an item is and who is responsible for it, on the owner connection (no one's view): null when it doesn't exist. */
export async function resolveItem(sql: Sql, kind: NoticeEnteredKind, id: string | null): Promise<NoticeItem | null> {
  if (kind === "other" || !id)
    return {
      kind,
      id: null,
      tenantId: null,
      platformOwned: false,
      affectedAccountId: null,
      affectedUserId: null,
      label: "",
      link: null,
    };
  const r = await locate(sql, kind, id);
  if (!r) return null;
  const affectedAccountId = r.accountId ?? (await accountOf(sql, r.userId));
  const [platform] = r.tenantId ? await sql`select 1 from personal_academies where tenant_id = ${r.tenantId}` : [];
  return {
    kind,
    id,
    tenantId: r.tenantId,
    platformOwned: !!platform,
    affectedAccountId,
    affectedUserId: r.userId,
    label: (r.label || "").slice(0, 300),
    link: r.link,
  };
}

interface Located {
  tenantId: string | null;
  userId: string | null;
  accountId: string | null;
  label: string;
  link: string | null;
}

/** Who is behind an item of a course, a lesson, a file, a film, a presentation or a creative piece. */
async function locate(sql: Sql, kind: NoticeItemKind, id: string): Promise<Located | null> {
  switch (kind) {
    case "course": {
      const [c] = await sql<
        {
          tenantId: string;
          title: string;
          ownerAccountId: string | null;
          ownerUserId: string | null;
          createdBy: string;
        }[]
      >`
        select tenant_id, title, owner_account_id, owner_user_id, created_by from courses where id = ${id}`;
      return c
        ? {
            tenantId: c.tenantId,
            userId: c.ownerAccountId ? null : (c.ownerUserId ?? c.createdBy),
            accountId: c.ownerAccountId,
            label: c.title,
            link: `/courses/${id}`,
          }
        : null;
    }
    case "lesson": {
      const [l] = await sql<
        {
          tenantId: string;
          title: string;
          courseId: string;
          ownerAccountId: string | null;
          ownerUserId: string | null;
          createdBy: string;
        }[]
      >`
        select lo.tenant_id, lo.title, c.id as course_id, c.owner_account_id, c.owner_user_id, c.created_by
        from learning_objects lo join course_modules m on m.id = lo.module_id join courses c on c.id = m.course_id where lo.id = ${id}`;
      return l
        ? {
            tenantId: l.tenantId,
            userId: l.ownerAccountId ? null : (l.ownerUserId ?? l.createdBy),
            accountId: l.ownerAccountId,
            label: l.title,
            link: `/learn/${l.courseId}/${id}`,
          }
        : null;
    }
    case "course_file": {
      const [f] = await sql<
        { tenantId: string; name: string; uploadedBy: string | null; courseId: string }[]
      >`select tenant_id, name, uploaded_by, course_id from course_files where id = ${id}`;
      return f
        ? { tenantId: f.tenantId, userId: f.uploadedBy, accountId: null, label: f.name, link: `/courses/${f.courseId}` }
        : null;
    }
    case "video": {
      const [v] = await sql<
        { tenantId: string; title: string | null; originalFilename: string | null; createdBy: string }[]
      >`
        select tenant_id, title, original_filename, created_by from video_assets where id = ${id}`;
      return v
        ? {
            tenantId: v.tenantId,
            userId: v.createdBy,
            accountId: null,
            label: v.title || v.originalFilename || "",
            link: `/media`,
          }
        : null;
    }
    case "presentation": {
      const [p] = await sql<
        { tenantId: string; title: string; createdBy: string | null }[]
      >`select tenant_id, title, created_by from presentations where id = ${id}`;
      return p
        ? { tenantId: p.tenantId, userId: p.createdBy, accountId: null, label: p.title, link: `/presentations/${id}` }
        : null;
    }
    case "creative_artifact": {
      const [a] = await sql<
        { tenantId: string | null; title: string; userId: string | null; accountId: string | null; spaceId: string }[]
      >`
        select s.tenant_id, a.title, m.user_id, m.account_id, a.space_id from creative_artifacts a join creative_spaces s on s.id = a.space_id
        left join creative_members m on m.id = a.owner_id where a.id = ${id}`;
      return a
        ? {
            tenantId: a.tenantId,
            userId: a.userId,
            accountId: a.accountId,
            label: a.title,
            link: `/creative/${a.spaceId}`,
          }
        : null;
    }
    default:
      return locateMore(sql, kind, id);
  }
}

/** Kinds `locate` hands on: who is behind a mentoring file, a profile, a message, an organisation or a post. */
async function locateMore(
  sql: Sql,
  kind: Exclude<NoticeItemKind, "course" | "lesson" | "course_file" | "video" | "presentation" | "creative_artifact">,
  id: string,
): Promise<Located | null> {
  switch (kind) {
    case "mentoring_file": {
      const [f] = await sql<
        { tenantId: string; name: string; uploadedBy: string | null }[]
      >`select tenant_id, name, uploaded_by from mentoring_files where id = ${id}`;
      return f
        ? { tenantId: f.tenantId, userId: f.uploadedBy, accountId: null, label: f.name, link: `/mentoring` }
        : null;
    }
    case "trainer_profile": {
      const [t] = await sql<{ tenantId: string; name: string; slug: string }[]>`
        select t.tenant_id, u.name, tn.slug from trainer_profiles t join users u on u.id = t.user_id join tenants tn on tn.id = t.tenant_id where t.user_id = ${id}`;
      return t
        ? { tenantId: t.tenantId, userId: id, accountId: null, label: t.name, link: `/o/${t.slug}/trainer/${id}` }
        : null;
    }
    case "mentor_profile": {
      const [m] = await sql<
        { tenantId: string; name: string }[]
      >`select p.tenant_id, u.name from mentor_profiles p join users u on u.id = p.user_id where p.user_id = ${id}`;
      return m ? { tenantId: m.tenantId, userId: id, accountId: null, label: m.name, link: `/mentoring` } : null;
    }
    case "message": {
      const [m] = await sql<
        { tenantId: string; authorId: string | null; authorName: string | null; conversationId: string }[]
      >`
        select m.tenant_id, m.author_id, u.name as author_name, m.conversation_id from messages m left join users u on u.id = m.author_id where m.id = ${id}`;
      return m
        ? {
            tenantId: m.tenantId,
            userId: m.authorId,
            accountId: null,
            label: m.authorName ?? "",
            link: `/inbox?c=${m.conversationId}`,
          }
        : null;
    }
    case "organisation": {
      const [o] = await sql<{ name: string; slug: string }[]>`select name, slug from tenants where id = ${id}`;
      return o ? { tenantId: id, userId: null, accountId: null, label: o.name, link: `/o/${o.slug}` } : null;
    }
    case "community_post": {
      const [p] = await sql<
        { tenantId: string | null; authorId: string | null; title: string; topicId: string; areaId: string }[]
      >`
        select coalesce(ar.tenant_id, s.tenant_id) as tenant_id, p.author_id, t.title, t.id as topic_id, ar.id as area_id
        from community_posts p join community_topics t on t.id = p.topic_id join community_areas ar on ar.id = t.area_id
        left join creative_spaces s on s.id = ar.space_id where p.id = ${id}`;
      return p
        ? {
            tenantId: p.tenantId,
            userId: null,
            accountId: p.authorId,
            label: p.title,
            link: `/community#topic=${p.topicId}`,
          }
        : null;
    }
  }
}

/**
 * The reported text, where the people deciding can't open the item themselves: a message (only its
 * conversation's members read it; the reporter is one and hands it over) or a community post.
 */
export async function excerptOf(sql: Sql, keyring: Keyring, item: NoticeItem): Promise<string | null> {
  if (item.kind === "message" && item.tenantId) {
    return withTenant(sql, { tenantId: item.tenantId }, async (tx) => {
      const [m] = await tx<{ body: string }[]>`select body from messages where id = ${item.id}`;
      return m ? (await keyring.decryptOr(tx, item.tenantId!, F_BODY, m.body, "")) || null : null;
    });
  }
  if (item.kind === "community_post") {
    const [p] = await sql<{ body: string }[]>`select body from community_posts where id = ${item.id}`;
    return p?.body || null;
  }
  return null;
}

/** True for an organisation session of this organisation. */
const inOrganisation = (claims: Claims, tenantId: string | null) =>
  !!tenantId && claims.kind !== "account" && claims.tid === tenantId;
const inTenant = <T>(sql: Sql, claims: Claims, fn: (tx: Tx) => Promise<T>) =>
  withTenant(sql, { tenantId: claims.tid, userId: claims.sub }, fn);
const one = async (rows: PromiseLike<ArrayLike<unknown>>) => (await rows).length > 0;

/** Public pages of a published organisation the platform hasn't hidden (ADR 0267). */
const published = (tx: Sql | Tx, tenant: string) => tx`
  exists (select 1 from organisation_profiles p where p.tenant_id = ${tenant} and p.published)
  and not exists (select 1 from organisation_restrictions r where r.tenant_id = ${tenant} and r.kind = 'catalogue_hidden' and r.lifted_at is null and r.effective_at <= now())`;

/**
 * Whether this person sees the item where they are: in their organisation as its own pages show it
 * (the same checks), or on an organisation's public pages. The item is `resolveItem`'s.
 */
export async function canSee(sql: Sql, claims: Claims, item: NoticeItem): Promise<boolean> {
  const id = item.id!;
  const teach = can(claims, "teach");
  const here = inOrganisation(claims, item.tenantId);
  switch (item.kind) {
    case "course": {
      if (
        await one(
          sql`select 1 from courses c where c.id = ${id} and c.status = 'published' and c.listed_publicly and ${published(sql, item.tenantId!)}`,
        )
      )
        return true;
      return (
        here &&
        inTenant(sql, claims, (tx) =>
          one(tx`select 1 from courses where id = ${id}
        and (${teach}::boolean and (owner_user_id is null or owner_user_id = ${claims.sub}) or course_access(id, ${claims.sub}))`),
        )
      );
    }
    case "lesson":
      return (
        here &&
        inTenant(sql, claims, (tx) =>
          one(tx`select 1 from learning_objects lo join course_modules m on m.id = lo.module_id
        where lo.id = ${id} and (${teach}::boolean or course_access(m.course_id, ${claims.sub}))`),
        )
      );
    case "course_file":
      return (
        here &&
        inTenant(sql, claims, (tx) =>
          one(
            tx`select 1 from course_files where id = ${id} and (${teach}::boolean or course_access(course_id, ${claims.sub}))`,
          ),
        )
      );
    case "video": {
      // The preview video of a public course page.
      if (
        await one(sql`select 1 from courses c join video_assets v on v.id = c.preview_video_id where v.id = ${id} and v.status = 'ready'
        and v.likeness_revoked_at is null and c.status = 'published' and c.listed_publicly and ${published(sql, item.tenantId!)}`)
      )
        return true;
      return (
        here &&
        inTenant(sql, claims, (tx) =>
          one(tx`select 1 from video_assets v left join learning_objects lo on lo.id = v.learning_object_id
        left join course_modules m on m.id = lo.module_id where v.id = ${id}
        and (${teach}::boolean or (v.status = 'ready' and v.likeness_revoked_at is null and m.course_id is not null and course_access(m.course_id, ${claims.sub})))`),
        )
      );
    }
    case "presentation":
      return (
        here &&
        inTenant(
          sql,
          claims,
          async (tx) =>
            (await one(tx`select 1 from presentations where id = ${id}`)) &&
            (teach || learnerMaySee(tx, claims.sub, id)),
        )
      );
    case "creative_artifact": {
      try {
        const actor = await creativeActor(sql, claims);
        return await withCreative(sql, actor, (tx) => one(tx`select 1 from creative_artifacts where id = ${id}`));
      } catch {
        return false;
      }
    }
    default:
      return canSeeMore(sql, claims, item, { id, here });
  }
}

/** Kinds `canSee` hands on: mentoring files, profiles, messages, organisations and community posts. */
async function canSeeMore(
  sql: Sql,
  claims: Claims,
  item: NoticeItem,
  { id, here }: { id: string; here: boolean },
): Promise<boolean> {
  switch (item.kind) {
    case "mentoring_file":
      return (
        here &&
        inTenant(sql, claims, (tx) =>
          one(tx`select 1 from mentoring_files f join mentoring_workspaces w on w.id = f.workspace_id
        where f.id = ${id} and ${claims.sub} in (w.mentor_id, w.mentee_id)`),
        )
      );
    case "trainer_profile": {
      if (
        await one(sql`select 1 from trainer_profiles t join users u on u.id = t.user_id where t.user_id = ${id} and t.listed and t.featured_position is not null
        and u.erased_at is null and roles_can(u.roles, 'teach') and ${published(sql, item.tenantId!)}`)
      )
        return true;
      return here && inTenant(sql, claims, (tx) => one(tx`select 1 from trainer_profiles where user_id = ${id}`));
    }
    case "mentor_profile":
      return (
        here && inTenant(sql, claims, (tx) => one(tx`select 1 from mentor_profiles where user_id = ${id} and active`))
      );
    case "message":
      return (
        here &&
        inTenant(sql, claims, (tx) =>
          one(tx`select 1 from messages m join conversation_members me on me.conversation_id = m.conversation_id
        where m.id = ${id} and me.user_id = ${claims.sub}`),
        )
      );
    case "organisation":
      return here || one(sql`select 1 where ${published(sql, id)}`);
    case "community_post": {
      try {
        const a = await communityActor(sql, claims);
        return await one(sql`select 1 from community_posts p join community_topics t on t.id = p.topic_id
          where p.id = ${id} and p.deleted_at is null and (not p.hidden or p.author_id = ${a.accountId})
            and t.area_id in (select v.id from (${visibleAreas(sql, a)}) v)`);
      } catch {
        return false;
      }
    }
    default:
      return false;
  }
}

/** What goes into the trash on a decision: the item, its title, its owner and who decided. */
interface ModeratedEntry {
  tenantId: string;
  kind: TenantTrashKind;
  itemId: string;
  title: string;
  ownerUserId: string | null;
  deletedBy: string | null;
}

/** Into the trash, marked as removed on a decision: nobody restores it (ADR 0332). */
async function trashModerated(sql: Sql, entry: ModeratedEntry) {
  const { tenantId, kind, itemId, title, ownerUserId, deletedBy } = entry;
  await withTenant(sql, { tenantId, system: true }, async (tx) => {
    await trashInOrganisation(tx, { tenantId, kind, itemId, title, ownerUserId, deletedBy, scope: "organisation" });
    await tx`update trash_items set moderated = true where kind = ${kind} and item_id = ${itemId}`;
  });
}

/**
 * Does what a decision says to the content: removed (into the trash, not to be restored) or
 * restricted (shown to fewer people: unlisted, hidden, private). Answers what the statement of
 * reasons names; `by` is the deciding member of the organisation (null for the platform's team). A
 * measure on an account is notices.ts's.
 */
export async function applyToContent(
  sql: Sql,
  item: NoticeItem,
  decision: "removed" | "restricted",
  by: string | null,
): Promise<"content_removed" | "content_hidden" | "visibility_restricted"> {
  const id = item.id!;
  const tenant = item.tenantId;
  const removed = "content_removed" as const,
    restricted = "visibility_restricted" as const;
  const toTrash = (kind: TenantTrashKind) =>
    trashModerated(sql, {
      tenantId: tenant!,
      kind,
      itemId: id,
      title: item.label,
      ownerUserId: item.affectedUserId,
      deletedBy: by,
    });
  switch (item.kind) {
    case "course":
      if (decision === "removed") {
        await sql`update courses set status = 'archived', archive_reason = 'moderation', archived_at = now(), listed_publicly = false, updated_at = now() where id = ${id}`;
        return removed;
      }
      await sql`update courses set listed_publicly = false, updated_at = now() where id = ${id}`;
      return restricted;
    case "lesson":
      await toTrash("learning_object");
      return removed;
    case "course_file":
      await toTrash("course_file");
      return removed;
    case "video":
      await toTrash("video");
      return removed;
    case "presentation":
      await toTrash("presentation");
      return removed;
    case "mentoring_file":
      await toTrash("mentoring_file");
      return removed;
    case "creative_artifact": {
      if (decision === "restricted") {
        await sql`update creative_artifacts set visibility = 'private' where id = ${id}`;
        return restricted;
      }
      const [a] = await sql<{ revision: number }[]>`select revision from creative_artifacts where id = ${id}`;
      if (a) await trashCreativeDraft(sql, { artifactId: id, revision: a.revision, title: item.label });
      await sql`update trash_items set moderated = true where kind = 'creative_draft' and item_id = ${id}`;
      return removed;
    }
    case "trainer_profile":
      await sql`update trainer_profiles set listed = false where user_id = ${id}`;
      return restricted;
    case "mentor_profile":
      await sql`update mentor_profiles set active = false where user_id = ${id}`;
      return restricted;
    case "organisation":
      await sql`update organisation_profiles set published = false where tenant_id = ${id}`;
      return restricted;
    case "community_post": {
      if (decision === "restricted") {
        await sql`update community_posts set hidden = true where id = ${id}`;
        return "content_hidden";
      }
      const [p] = await sql<{ authorId: string | null }[]>`select author_id from community_posts where id = ${id}`;
      if (p?.authorId)
        await trashForAccount(sql, { accountId: p.authorId, kind: "community_post", itemId: id, title: item.label });
      else await sql`update community_posts set deleted_at = now() where id = ${id} and deleted_at is null`;
      await sql`update trash_items set moderated = true where kind = 'community_post' and item_id = ${id}`;
      return removed;
    }
    default:
      throw new Error(`nothing to do to a ${item.kind}`);
  }
}

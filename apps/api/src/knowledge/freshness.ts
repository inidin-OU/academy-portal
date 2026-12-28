// Course sources kept fresh: changed sources are found, the course's authors told, and lessons revised.
import type postgres from "postgres";
import { markdownWords, topics, type Locale } from "@academy/contracts";
import { RefusalError } from "../ai/provider.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { nextTenantDay } from "../time/customer.js";
import { appendEvent } from "../events/outbox.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import * as catalog from "../modules/catalog/repo.js";
import { validateContent } from "../modules/catalog/content.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { viewerOf } from "./access.js";
import { refreshCourseAccess } from "./course-access.js";
import { writeLesson, type LessonWriterDeps } from "./lesson-writer.js";
import { inRegionOf } from "../ai/region.js";
import { ignorePublishFailure } from "../logging/ignored.js";

interface Logger {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

const MAX_ATTEMPTS = 3;
/** The "sources" heading a lesson was written with tells its language. */
const HEADINGS: [Locale, string][] = [
  ["de", "## Quellen"],
  ["es", "## Fuentes"],
  ["it", "## Fonti"],
  ["en", "## Sources"],
];

/**
 * Compares every lesson drafted from knowledge with its source documents (ADR 0019), across
 * organisations: a document with new content, or one removed, left out or no longer readable, opens
 * an alert; one back to what the lesson was written from closes it. Documents still being read or
 * analysed wait. Runs as the table owner.
 */
export async function scanCourseSources(sql: Sql): Promise<void> {
  // Permissions first (ADR 0020): a source's new readers apply to its courses at once.
  await sql`select refresh_course_source_access(null)`;
  await sql`
    with state as (
      select s.id, s.tenant_id, s.course_id, s.learning_object_id,
        case when d.id is null or d.status in ('excluded', 'skipped', 'failed') then 'gone'
             when d.status = 'ready' and d.content_hash is distinct from s.content_hash then 'changed' end as kind
      from course_sources s left join knowledge_documents d on d.id = s.document_id
    ),
    opened as (
      insert into course_source_alerts (tenant_id, course_source_id, course_id, learning_object_id, kind)
      select tenant_id, id, course_id, learning_object_id, kind from state where kind is not null
      on conflict (course_source_id) do update set kind = excluded.kind, status = 'open', updated_at = now(),
        notified_at = case when course_source_alerts.status = 'resolved' then null else course_source_alerts.notified_at end,
        resolved_by = null, resolved_at = null
      where course_source_alerts.status = 'resolved' or course_source_alerts.kind <> excluded.kind
      returning 1
    )
    update course_source_alerts a set status = 'resolved', resolved_at = now(), updated_at = now()
    from state s where s.id = a.course_source_id and s.kind is null and a.status = 'open'
  `;
}

/**
 * Tells the people who look after a course with new alerts (its author, the teachers of classes it
 * is assigned to, else the organisation's administrators): one email per course and day at most.
 */
export async function notifyCourseAuthors(deps: {
  sql: Sql;
  mailer: Mailer;
  hub: RealtimeHub;
  webUrl: string;
  log: Logger;
}): Promise<void> {
  const { sql, mailer, hub, webUrl, log } = deps;
  const courses = await sql<
    {
      tenantId: string;
      courseId: string;
      title: string;
      createdBy: string | null;
      organisation: string;
      lessons: number;
    }[]
  >`
    select c.tenant_id, c.id as course_id, c.title, c.created_by, t.name as organisation,
      (select count(distinct x.learning_object_id)::int from course_source_alerts x where x.course_id = c.id and x.status = 'open') as lessons
    from courses c join tenants t on t.id = c.tenant_id
    where exists (select 1 from course_source_alerts a where a.course_id = c.id and a.status = 'open' and a.notified_at is null)
      and not exists (select 1 from course_source_alerts b where b.course_id = c.id and b.notified_at > now() - interval '1 day')
  `;
  for (const course of courses) {
    const { tenantId, courseId } = course;
    const recipients = await withTenant(sql, { tenantId }, async (tx) => {
      let people = await tx<{ email: string; name: string; locale: Locale | null }[]>`
        select u.email, u.name, u.locale from users u
        where u.erased_at is null and u.suspended_at is null and (
          u.id = ${course.createdBy}
          or u.id in (select m.user_id from course_class_assignments a join class_members m on m.class_id = a.class_id and m.role = 'teacher'
                      where a.course_id = ${courseId})
        )
      `;
      if (!people.length) {
        people = await tx<{ email: string; name: string; locale: Locale | null }[]>`
          select email, name, locale from users where erased_at is null and suspended_at is null and roles_can(roles, 'manageOrg')
        `;
      }
      await tx`update course_source_alerts set notified_at = now() where course_id = ${courseId} and status = 'open' and notified_at is null`;
      return people;
    });
    const link = `${webUrl}/author/${courseId}#content`;
    for (const p of recipients) {
      await mailer
        .send(
          renderMail("course_sources_changed", p.locale, p.email, {
            name: p.name,
            organisation: course.organisation,
            link,
            topic: course.title,
            count: course.lessons,
          }),
        )
        .catch((err: unknown) => log.warn({ err, courseId }, "course source notice could not be sent"));
    }
    await hub.publish(topics.course(tenantId, courseId), { kind: "course.sources" }).catch(ignorePublishFailure);
  }
}

/** Marks a lesson as current again after its author edited it: its sources are taken as they are now. */
export async function confirmLessonCurrent(tx: Tx, learningObjectId: string, userId: string): Promise<number> {
  await tx`
    update course_sources s set content_hash = d.content_hash
    from knowledge_documents d where d.id = s.document_id and s.learning_object_id = ${learningObjectId} and d.status = 'ready'
  `;
  // A removed source is let go (its alert goes with it).
  const gone = await tx`
    delete from course_sources s where s.learning_object_id = ${learningObjectId}
      and (s.document_id is null or exists (select 1 from knowledge_documents d where d.id = s.document_id and d.status in ('excluded', 'skipped', 'failed')))
    returning id
  `;
  const resolved = await tx<{ courseId: string }[]>`
    update course_source_alerts set status = 'resolved', resolved_by = ${userId}, resolved_at = now(), updated_at = now()
    where learning_object_id = ${learningObjectId} and status = 'open'
    returning course_id
  `;
  const [lesson] = await tx<
    { courseId: string }[]
  >`select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = ${learningObjectId}`;
  if (lesson) await refreshCourseAccess(tx, lesson.courseId);
  return gone.length + resolved.length;
}

/** The language a lesson is drafted again in: the first known (its draft's, its kit topic's), else its "sources" heading's. */
function lessonLanguage(known: (Locale | undefined)[], body: string | null): Locale {
  return known.find(Boolean) ?? HEADINGS.find(([, h]) => body?.includes(h))?.[0] ?? "en";
}

interface RevisionSource {
  documentId: string;
  title: string;
  chunkIds: string[];
  contentHash: string | null;
}

/** Puts a revision in place of the lesson: its text, and the sources it was written from. */
export async function applyRevision(
  tx: Tx,
  tenantId: string,
  revisionId: string,
): Promise<{ courseId: string; learningObjectId: string }> {
  const [rev] = await tx<
    { courseId: string; learningObjectId: string; status: string; body: string | null; sources: RevisionSource[] }[]
  >`
    select course_id, learning_object_id, status, body, sources from lesson_revisions where id = ${revisionId} for update
  `;
  if (!rev) throw new HttpError(404, "not_found", "revision not found");
  if (rev.status !== "ready" || !rev.body) throw new HttpError(409, "revision_not_ready", "the revision isn't ready");
  await catalog.updateLearningObject(tx, rev.learningObjectId, {
    content: validateContent("reading", { body: rev.body }),
    durationSeconds: Math.max(60, Math.round((markdownWords(rev.body) / 200) * 60)),
  });
  // The lesson now stands on these sources: the old ones and their alerts go.
  await tx`delete from course_sources where learning_object_id = ${rev.learningObjectId}`;
  for (const s of rev.sources) {
    await tx`
      insert into course_sources (tenant_id, course_id, learning_object_id, document_id, document_title, content_hash, chunk_ids)
      values (${tenantId}, ${rev.courseId}, ${rev.learningObjectId}, ${s.documentId}, ${s.title}, ${s.contentHash}, ${s.chunkIds}::bigint[])
      on conflict (learning_object_id, document_id) do nothing
    `;
  }
  await refreshCourseAccess(tx, rev.courseId);
  await tx`update lesson_revisions set status = 'applied', updated_at = now() where id = ${revisionId}`;
  await appendEvent(tx, tenantId, "course.updated", { courseId: rev.courseId }, `courses/${rev.courseId}`);
  return { courseId: rev.courseId, learningObjectId: rev.learningObjectId };
}

interface RevisionJob {
  id: string;
  tenantId: string;
  courseId: string;
  learningObjectId: string;
  createdBy: string | null;
  attempts: number;
}

/**
 * Drafts lessons again from their sources' current content (ADR 0019), with the course generator's
 * lesson writer: same objective, same documents (those still released). The course is not touched
 * until the author applies the revision.
 */
export class LessonRevisionRunner {
  private running = false;
  private loops: Promise<void>[] = [];

  constructor(private readonly deps: LessonWriterDeps & { log: Logger; pollMs?: number }) {}

  async processNext(): Promise<boolean> {
    const [job] = await this.deps.sql<RevisionJob[]>`
      update lesson_revisions set status = 'running', attempts = attempts + 1, locked_until = now() + interval '10 minutes', updated_at = now()
      where id = (
        select id from lesson_revisions
        where status in ('queued', 'running') and run_after <= now() and (locked_until is null or locked_until < now())
        order by run_after limit 1 for update skip locked
      )
      returning id, tenant_id, course_id, learning_object_id, created_by, attempts
    `;
    if (!job) return false;
    const { sql, log } = this.deps;
    try {
      const done = await inRegionOf(sql, job.tenantId, () => this.revise(job));
      await withTenant(
        sql,
        { tenantId: job.tenantId },
        (tx) => tx`
        update lesson_revisions set status = 'ready', body = ${done.body}, sources = ${tx.json(done.sources as unknown as postgres.JSONValue)},
          error = null, locked_until = null, updated_at = now()
        where id = ${job.id}
      `,
      );
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      const budget = err instanceof HttpError && err.code === "budget_exhausted";
      const noModel = err instanceof HttpError && err.code === "ai_not_connected";
      const retry =
        budget ||
        noModel ||
        (!(err instanceof HttpError) && !(err instanceof RefusalError) && job.attempts < MAX_ATTEMPTS);
      log.warn({ err: message, revision: job.id, retry }, "lesson revision failed");
      // Over budget: the organisation's next day (ADR 0535, stage 2).
      const tomorrow = budget ? await nextTenantDay(sql, job.tenantId) : null;
      await withTenant(
        sql,
        { tenantId: job.tenantId },
        (tx) => tx`
        update lesson_revisions set status = ${retry ? "queued" : "failed"}, error = ${message}, locked_until = null, updated_at = now(),
          attempts = attempts - ${budget || noModel ? 1 : 0},
          run_after = ${
            budget
              ? tx`${tomorrow}::timestamptz`
              : noModel
                ? tx`now() + interval '15 minutes'`
                : tx`now() + ${`${60 * 2 ** job.attempts} seconds`}::interval`
          }
        where id = ${job.id}
      `,
      );
    }
    return true;
  }

  start(): void {
    this.running = true;
    this.loops.push(
      (async () => {
        while (this.running) {
          let worked = false;
          try {
            worked = await this.processNext();
          } catch (err) {
            this.deps.log.error({ err }, "lesson revision worker error");
          }
          if (!worked && this.running) await new Promise((r) => setTimeout(r, this.deps.pollMs ?? 5000));
        }
      })(),
    );
  }

  async stop(): Promise<void> {
    this.running = false;
    await Promise.all(this.loops);
    this.loops = [];
  }

  private async revise(job: RevisionJob): Promise<{ body: string; sources: RevisionSource[] }> {
    const { sql } = this.deps;
    // A course of the course factory is written in its topic's language (ADR 0515); the topics have no tenant rule, so read here.
    const [kit] = await sql<{ language: Locale }[]>`
      select t.language from courses c join kit_topics t on t.id = c.kit_topic_id where c.id = ${job.courseId} and c.tenant_id = ${job.tenantId}
    `;
    const brief = await withTenant(sql, { tenantId: job.tenantId }, async (tx) => {
      const [lo] = await tx<{ title: string; body: string | null; courseTitle: string }[]>`
        select lo.title, lo.content->>'body' as body, c.title as course_title
        from learning_objects lo join course_modules m on m.id = lo.module_id join courses c on c.id = m.course_id
        where lo.id = ${job.learningObjectId}
      `;
      if (!lo) throw new HttpError(404, "not_found", "the lesson no longer exists");
      const docs = await tx<{ id: string }[]>`
        select d.id from course_sources s join knowledge_documents d on d.id = s.document_id
        where s.learning_object_id = ${job.learningObjectId} and d.status = 'ready'
      `;
      if (!docs.length)
        throw new HttpError(409, "sources_gone", "none of the lesson's sources is in the knowledge any more");
      // The objective and brief it was drafted with, when the course came from the generator.
      const [gen] = await tx<
        {
          request: { audience?: string; level?: string; language?: Locale } | null;
          lessons: { title: string; objective: string }[] | null;
        }[]
      >`
        select request, (select jsonb_agg(l) from jsonb_array_elements(state->'outline'->'modules') m, jsonb_array_elements(m->'lessons') l) as lessons
        from course_generations where course_id = ${job.courseId} order by created_at desc limit 1
      `;
      const planned = gen?.lessons?.find((l) => l.title === lo.title);
      const language = lessonLanguage([gen?.request?.language, kit?.language], lo.body);
      return {
        viewer: job.createdBy ? await viewerOf(tx, job.createdBy) : { userId: "", mode: "admin" as const },
        courseTitle: lo.courseTitle,
        title: lo.title,
        objective: planned?.objective ?? lo.title,
        audience: gen?.request?.audience ?? "",
        level: gen?.request?.level ?? "basic",
        language,
        questions: 0,
        documentIds: docs.map((d) => d.id),
      };
    });
    const written = await writeLesson(this.deps, job.tenantId, job.createdBy, brief);
    if (!written) throw new HttpError(422, "nothing_grounded", "the current sources don't cover this lesson any more");
    const hashes = await withTenant(
      sql,
      { tenantId: job.tenantId },
      (tx) => tx<{ id: string; contentHash: string | null }[]>`
      select id, content_hash from knowledge_documents where id = any(${written.sources.map((s) => s.documentId)}::uuid[])
    `,
    );
    const hashOf = new Map(hashes.map((h) => [h.id, h.contentHash]));
    return {
      body: written.body,
      sources: written.sources.map((s) => ({ ...s, contentHash: hashOf.get(s.documentId) ?? null })),
    };
  }
}

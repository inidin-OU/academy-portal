import type { CourseKnowledgeAudience } from "@academy/contracts";
import type { Tx } from "../db/client.js";
import { HttpError } from "../errors.js";

/** Takes the current permissions of the documents a course (or every course) stands on (ADR 0020). */
export async function refreshCourseAccess(tx: Tx, courseId: string | null): Promise<void> {
  await tx`select refresh_course_source_access(${courseId}::uuid)`;
}

/** Of these people, those who may not read every source of the course. */
export async function peopleWithoutAccess(
  tx: Tx,
  courseId: string,
  userIds: string[],
): Promise<{ id: string; name: string }[]> {
  if (!userIds.length) return [];
  return tx<{ id: string; name: string }[]>`
    select id, name from users where id = any(${userIds}::uuid[]) and not course_knowledge_ok(${courseId}, id) order by lower(name)
  `;
}

/** Refuses an assignment that would give the course to people who may not read its sources, naming them. */
export async function refuseWithoutAccess(tx: Tx, courseId: string, userIds: string[]): Promise<void> {
  const missing = await peopleWithoutAccess(tx, courseId, userIds);
  if (missing.length) {
    throw new HttpError(
      409,
      "knowledge_access_missing",
      `these people may not read the course's sources: ${missing.map((p) => p.name).join(", ")}`,
      { people: missing },
    );
  }
}

/** Refuses opening the course to the whole organisation (or the world) unless everyone may read its sources. */
export async function refuseUnlessOpen(tx: Tx, courseId: string): Promise<void> {
  const [r] = await tx<{ open: boolean }[]>`select course_knowledge_open(${courseId}) as open`;
  if (!r?.open)
    throw new HttpError(
      409,
      "knowledge_restricted",
      "this course stands on sources not everyone may read: assign it to the people who may",
    );
}

type DocRow = {
  title: string;
  known: boolean;
  readers: string[];
  labels: string[];
  audienceAll: boolean;
  classIds: string[];
};

async function describe(tx: Tx, docs: DocRow[], people: number, total: number): Promise<CourseKnowledgeAudience> {
  const principalIds = [...new Set(docs.flatMap((d) => [...d.readers, ...d.labels]))];
  const principals = principalIds.length
    ? await tx<
        {
          id: string;
          kind: CourseKnowledgeAudience["documents"][number]["readers"][number]["kind"];
          system: string;
          name: string | null;
          restricts: boolean;
        }[]
      >`
        select id, kind, system, coalesce(display_name, external_id) as name, access_relevant as restricts from knowledge_principals where id = any(${principalIds}::uuid[])
      `
    : [];
  const byId = new Map(principals.map((p) => [p.id, p]));
  const classIds = [...new Set(docs.flatMap((d) => d.classIds))];
  const classes = classIds.length
    ? await tx<{ id: string; name: string }[]>`select id, name from classes where id = any(${classIds}::uuid[])`
    : [];
  const className = new Map(classes.map((c) => [c.id, c.name]));
  return {
    openToAll:
      people === total &&
      docs.every(
        (d) =>
          d.audienceAll &&
          (!d.known || d.readers.some((r) => byId.get(r)?.kind === "everyone")) &&
          !d.labels.some((l) => byId.get(l)?.restricts),
      ),
    people,
    total,
    documents: docs.map((d) => ({
      title: d.title,
      known: d.known,
      readers: d.readers.flatMap((r) =>
        byId.has(r) ? [{ kind: byId.get(r)!.kind, system: byId.get(r)!.system, name: byId.get(r)!.name }] : [],
      ),
      labels: d.labels.flatMap((l) => (byId.get(l)?.restricts ? [byId.get(l)!.name ?? "—"] : [])),
      classes: d.audienceAll ? [] : d.classIds.map((c) => className.get(c) ?? "—"),
    })),
  };
}

/** Who may take a course drafted from knowledge: those who may read every source it stands on. */
export async function courseAudience(tx: Tx, courseId: string): Promise<CourseKnowledgeAudience> {
  const docs = await tx<DocRow[]>`
    select distinct on (coalesce(s.document_id::text, s.document_title)) s.document_title as title, s.access_known as known, s.readers, s.labels, s.audience_all, s.class_ids
    from course_sources s where s.course_id = ${courseId}
    order by coalesce(s.document_id::text, s.document_title), s.id
  `;
  const [counts] = await tx<{ people: number; total: number }[]>`
    select count(*) filter (where course_knowledge_ok(${courseId}, u.id))::int as people, count(*)::int as total
    from users u where u.erased_at is null and not u.external
  `;
  return describe(tx, docs, counts!.people, counts!.total);
}

/** Before drafting: who could take a course made from these documents (all of them, at most). */
export async function materialAudience(tx: Tx, documentIds: string[]): Promise<CourseKnowledgeAudience> {
  if (!documentIds.length) return { openToAll: true, people: 0, total: 0, documents: [] };
  const docs = await tx<DocRow[]>`
    select d.title, d.access_known as known,
      coalesce((select array_agg(a.principal_id) from knowledge_document_access a where a.document_id = d.id and a.role = 'reader'), '{}') as readers,
      coalesce((select array_agg(a.principal_id) from knowledge_document_access a where a.document_id = d.id and a.role = 'label'), '{}') as labels,
      ks.audience_all,
      coalesce((select array_agg(sc.class_id) from knowledge_source_classes sc where sc.source_id = ks.id), '{}') as class_ids
    from knowledge_documents d join knowledge_sources ks on ks.id = d.source_id
    where d.id = any(${documentIds}::uuid[]) order by d.title
  `;
  const [counts] = await tx<{ people: number; total: number }[]>`
    select count(*) filter (where not exists (select 1 from unnest(${documentIds}::uuid[]) as doc(id) where not knowledge_person_can_read(doc.id, u.id)))::int as people,
      count(*)::int as total
    from users u where u.erased_at is null and not u.external
  `;
  return describe(tx, docs, counts!.people, counts!.total);
}

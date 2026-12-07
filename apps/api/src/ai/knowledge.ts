/** Course knowledge for the AI: retrieval chunks built from a course's material, and lexical retrieval. */
import {
  diagramText,
  markdownToPlain,
  presentationText,
  whiteboardText,
  type CanvasDeck,
  type PresentationKind,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { textSearchConfig } from "../media/language.js";
import type { Source } from "./provider.js";
import { MAX_CHARS, splitText } from "./split-text.js";

/** A retrieved passage with its course and where in it it lies. */
export interface Chunk {
  id: string;
  courseId: string;
  courseTitle: string;
  learningObjectId: string | null;
  kind: "course" | "reading" | "video" | "live_qa";
  title: string;
  text: string;
  startMs: number | null;
}

/** Transcript windows: ~45 s of speech, so a citation points at a moment, not a whole video. */
const WINDOW_MS = 45_000;

/** Groups timestamped transcript segments into windows. */
export function windowTranscript(segments: { startMs: number; endMs: number; text: string }[]) {
  const windows: { startMs: number; endMs: number; text: string }[] = [];
  for (const s of segments) {
    const w = windows.at(-1);
    if (w && s.startMs - w.startMs < WINDOW_MS && w.text.length + s.text.length < MAX_CHARS) {
      w.text += ` ${s.text}`;
      w.endMs = s.endMs;
    } else {
      windows.push({ ...s });
    }
  }
  return windows;
}

/** A retrieval chunk before it gets its course: the lesson it comes from, its kind, title, text and moment. */
interface ChunkInput {
  loId: string | null;
  kind: string;
  title: string;
  text: string;
  startMs?: number;
  endMs?: number;
  lang?: string;
}

/** A lesson in the order of its course, with what its content names. */
type Lesson = { id: string; type: string; title: string; content: Record<string, unknown> };

/** A lesson's text for retrieval: a reading, a presentation, whiteboard or diagram, a video's transcript. */
async function addLessonMaterial(tx: Tx, lo: Lesson, add: (r: ChunkInput) => void): Promise<void> {
  if (lo.type === "reading" && typeof lo.content.body === "string") {
    // The words without Markdown signs: search and the AI's passages read text, not formatting (ADR 0556).
    for (const text of splitText(markdownToPlain(lo.content.body)))
      add({ loId: lo.id, kind: "reading", title: lo.title, text });
  }
  if (lo.type === "presentation" && typeof lo.content.presentationId === "string") {
    const [p] = await tx<{ kind: PresentationKind; deck: CanvasDeck | null; pages: { text: string }[] }[]>`
          select kind, deck, pages from presentations where id = ${lo.content.presentationId}
        `;
    for (const part of p ? presentationText(p) : []) {
      for (const text of splitText(part)) add({ loId: lo.id, kind: "reading", title: lo.title, text });
    }
  }
  if (lo.type === "whiteboard" && typeof lo.content.whiteboardId === "string") {
    const [w] = await tx<
      { scene: { elements?: unknown } }[]
    >`select scene from whiteboards where id = ${lo.content.whiteboardId}`;
    for (const text of splitText(w ? whiteboardText(w.scene) : ""))
      add({ loId: lo.id, kind: "reading", title: lo.title, text });
  }
  if (lo.type === "diagram" && typeof lo.content.diagramId === "string") {
    const [d] = await tx<
      { doc: Record<string, unknown> }[]
    >`select doc from diagrams where id = ${lo.content.diagramId}`;
    for (const text of splitText(d ? diagramText(d.doc) : ""))
      add({ loId: lo.id, kind: "reading", title: lo.title, text });
  }
  if (lo.type === "video" && typeof lo.content.videoAssetId === "string")
    await addTranscript(tx, lo, lo.content.videoAssetId, add);
}

/** A ready video's transcript in windows of about 45 s; nothing while the video isn't ready. */
async function addTranscript(tx: Tx, lo: Lesson, videoAssetId: string, add: (r: ChunkInput) => void): Promise<void> {
  const [video] = await tx<{ language: string }[]>`
          select language from video_assets where id = ${videoAssetId} and status = 'ready'
        `;
  if (!video) return;
  const segments = await tx<{ startMs: number; endMs: number; text: string }[]>`
          select start_ms, end_ms, text from transcript_segments where video_asset_id = ${videoAssetId} order by seq
        `;
  for (const w of windowTranscript([...segments])) {
    add({
      loId: lo.id,
      kind: "video",
      title: lo.title,
      text: w.text,
      startMs: w.startMs,
      endMs: w.endMs,
      lang: textSearchConfig(video.language),
    });
  }
}

/**
 * Rebuilds a course's retrieval chunks from its current material: summary,
 * readings, processed video transcripts and answered live questions. Quizzes
 * and checkpoint questions are deliberately excluded.
 */
export async function reindexCourse(sql: Sql, tenantId: string, courseId: string): Promise<number> {
  return withTenant(sql, { tenantId }, async (tx) => {
    const [course] = await tx<
      { title: string; summary: string }[]
    >`select title, summary from courses where id = ${courseId}`;
    if (!course) return 0;
    const rows: Record<string, unknown>[] = [];
    const add = (r: ChunkInput) =>
      rows.push({
        tenant_id: tenantId,
        course_id: courseId,
        learning_object_id: r.loId,
        kind: r.kind,
        title: r.title,
        text: r.text,
        start_ms: r.startMs ?? null,
        end_ms: r.endMs ?? null,
        lang: r.lang ?? "english",
      });

    if (course.summary.trim()) add({ loId: null, kind: "course", title: course.title, text: course.summary });

    const los = await tx<{ id: string; type: string; title: string; content: Record<string, unknown> }[]>`
      select lo.id, lo.type, lo.title, lo.content
      from learning_objects lo join course_modules m on m.id = lo.module_id
      where m.course_id = ${courseId}
      order by m.position, lo.position
    `;
    for (const lo of los) await addLessonMaterial(tx, lo, add);

    const answered = await tx<{ title: string; text: string; answer: string }[]>`
      select s.title, q.text, q.answer
      from live_questions q join live_sessions s on s.id = q.session_id
      where s.course_id = ${courseId} and q.status = 'answered' and q.answer is not null
    `;
    for (const q of answered)
      add({ loId: null, kind: "live_qa", title: `Live Q&A: ${q.title}`, text: `Q: ${q.text}\nA: ${q.answer}` });

    await tx`delete from knowledge_chunks where course_id = ${courseId}`;
    for (let i = 0; i < rows.length; i += 500) await tx`insert into knowledge_chunks ${tx(rows.slice(i, i + 500))}`;
    return rows.length;
  });
}

/** What `retrieve` searches for, and where. */
export interface RetrieveOptions {
  query: string;
  /** Restrict to one course. */
  courseId?: string | null;
  /** Authors may retrieve from drafts; learners only from published courses. */
  includeDrafts: boolean;
  /** The learner asking: only courses they may open (restricted courses need an enrollment or a class). */
  userId?: string;
  /** "Ask about this moment": passages around this point of this video come first. */
  moment?: { learningObjectId: string; positionMs?: number };
  limit?: number;
}

/**
 * Lexical retrieval with OR semantics (natural questions rarely contain every
 * term of the answer), ranked by cover density. Access control is part of the
 * query: tenant isolation through RLS, course visibility through the filter.
 */
export async function retrieve(tx: Tx, opts: RetrieveOptions): Promise<Chunk[]> {
  const limit = opts.limit ?? 6;
  const visible = opts.includeDrafts
    ? tx`c.status <> 'archived'`
    : opts.userId
      ? tx`course_access(c.id, ${opts.userId})`
      : tx`c.status = 'published'`;
  const scope = opts.courseId ? tx`and k.course_id = ${opts.courseId}` : tx``;
  // A lesson in the trash (ADR 0326) is out at once, before the course's index is built again.
  const live = tx`(k.learning_object_id is null or exists (select 1 from learning_objects x where x.id = k.learning_object_id))`;

  const near: Chunk[] = opts.moment
    ? await tx<Chunk[]>`
        select k.id::text, k.course_id, c.title as course_title, k.learning_object_id, k.kind, k.title, k.text, k.start_ms
        from knowledge_chunks k join courses c on c.id = k.course_id
        where k.learning_object_id = ${opts.moment.learningObjectId} and ${visible} and ${live}
          ${
            opts.moment.positionMs !== undefined
              ? tx`and k.start_ms <= ${opts.moment.positionMs + 90_000} and coalesce(k.end_ms, k.start_ms) >= ${Math.max(0, opts.moment.positionMs - 90_000)}`
              : tx``
          }
        order by abs(coalesce(k.start_ms, 0) - ${opts.moment.positionMs ?? 0})
        limit 2
      `
    : [];

  const matched = await tx<Chunk[]>`
    select k.id::text, k.course_id, c.title as course_title, k.learning_object_id, k.kind, k.title, k.text, k.start_ms
    from knowledge_chunks k join courses c on c.id = k.course_id,
         lateral (select nullif(replace(plainto_tsquery(k.lang, ${opts.query})::text, '&', '|'), '')::tsquery as q) query
    where query.q is not null and k.tsv @@ query.q and ${visible} and ${live} ${scope}
    order by ts_rank_cd(k.tsv, query.q) desc, k.id
    limit ${limit}
  `;
  const seen = new Set(near.map((c) => c.id));
  return [...near, ...matched.filter((c) => !seen.has(c.id))].slice(0, limit);
}

/** A passage as a source the AI cites. */
export function toSource(c: Chunk): Source {
  const where =
    c.startMs !== null
      ? ` @ ${Math.floor(c.startMs / 60000)}:${String(Math.floor((c.startMs % 60000) / 1000)).padStart(2, "0")}`
      : "";
  return {
    title: `${c.title}${where} (${c.courseTitle})`,
    uri: `academy:${c.kind}:${c.learningObjectId ?? c.courseId}${c.startMs !== null ? `@${c.startMs}` : ""}`,
    text: c.text,
  };
}

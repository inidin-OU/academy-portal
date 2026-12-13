// A draft course made from a kit topic: its approved blocks become lessons with their as-of day and the points
// where sources disagree, module quizzes from their questions, and proposed deep dives for optional blocks.
import {
  codeBesideQuestion,
  QuizContent,
  textLocale,
  type KitBlockBody,
  type QuizQuestion,
  type TextLocale,
} from "@academy/contracts";
import type { Keyring } from "../crypto/keyring.js";
import { lessonPictures } from "../knowledge/own-pictures.js";
import type { ObjectStore } from "../storage/store.js";
import type { Sql, Tx } from "../db/client.js";
import { HttpError, notFound } from "../errors.js";
import { appendEvent } from "../events/outbox.js";
import * as catalog from "../modules/catalog/repo.js";
import { validateContent } from "../modules/catalog/content.js";
import { linkLessonKnowledge, settleCourseKnowledge } from "./knowledge-links.js";

/**
 * A course from a topic kit (ADR 0246): its approved blocks, in the order of its module templates,
 * become a draft course in the owner's catalogue. The platform's go into its own academy, an
 * organisation's into its catalogue, for a person to check and publish. Each module becomes a course
 * module; each block a lesson (its objectives, explanation, examples and the mistakes beginners make),
 * its exercises lessons with their model solutions, and the module's questions a quiz. Only approved
 * base versions are taken; a block without one is named, not guessed.
 */

const WORDS: Record<
  TextLocale,
  {
    objectives: string;
    examples: string;
    output: string;
    mistakes: string;
    exercise: string;
    start: string;
    solution: string;
    quiz: string;
  }
> = {
  en: {
    objectives: "You will be able to",
    examples: "Examples",
    output: "Output",
    mistakes: "Common mistakes",
    exercise: "Exercise",
    start: "Starting point",
    solution: "Model solution",
    quiz: "Quiz",
  },
  de: {
    objectives: "Sie können danach",
    examples: "Beispiele",
    output: "Ausgabe",
    mistakes: "Häufige Fehler",
    exercise: "Übung",
    start: "Ausgangspunkt",
    solution: "Musterlösung",
    quiz: "Quiz",
  },
  fr: {
    objectives: "Vous saurez ensuite",
    examples: "Exemples",
    output: "Sortie",
    mistakes: "Erreurs fréquentes",
    exercise: "Exercice",
    start: "Point de départ",
    solution: "Solution type",
    quiz: "Quiz",
  },
  es: {
    objectives: "Después podrá",
    examples: "Ejemplos",
    output: "Salida",
    mistakes: "Errores frecuentes",
    exercise: "Ejercicio",
    start: "Punto de partida",
    solution: "Solución modelo",
    quiz: "Cuestionario",
  },
  it: {
    objectives: "Dopo saprà",
    examples: "Esempi",
    output: "Output",
    mistakes: "Errori frequenti",
    exercise: "Esercizio",
    start: "Punto di partenza",
    solution: "Soluzione modello",
    quiz: "Quiz",
  },
  et: {
    objectives: "Pärast oskate",
    examples: "Näited",
    output: "Väljund",
    mistakes: "Sagedased vead",
    exercise: "Harjutus",
    start: "Lähtepunkt",
    solution: "Näidislahendus",
    quiz: "Test",
  },
};

/** Code in a fence longer than any run of backticks in it. */
const block = (code: string, lang = "") => {
  const ticks = "`".repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `${ticks}${lang}\n${code.replace(/\n$/, "")}\n${ticks}`;
};
const fence = (name: string, code: string) =>
  `**${name}**\n\n${block(code, name.includes(".") ? (name.split(".").pop() ?? "") : "")}`;

/** Text as a callout box of the course design (ADR 0592): a quote whose first line names its kind. */
const callout = (kind: "WARNING" | "TIP" | "NOTE", text: string) =>
  `> [!${kind}]\n${text
    .split("\n")
    .map((l) => (l ? `> ${l}` : ">"))
    .join("\n")}`;

/** A block's lesson: objectives, the explanation, its examples with their output, and the mistakes as warnings. */
export function lessonBody(body: KitBlockBody, w: (typeof WORDS)[TextLocale]): string {
  const parts = [`**${w.objectives}:**\n\n${body.objectives.map((o) => `- ${o}`).join("\n")}`, body.explanation.trim()];
  if (body.examples.length) {
    parts.push(
      `## ${w.examples}\n\n${body.examples
        .map((e) =>
          [
            `### ${e.title}`,
            ...Object.entries(e.files).map(([n, c]) => fence(n, c)),
            ...(e.expected ? [`${w.output}:\n\n${block(e.expected)}`] : []),
          ].join("\n\n"),
        )
        .join("\n\n")}`,
    );
  }
  if (body.mistakes.length)
    parts.push(
      `## ${w.mistakes}\n\n${body.mistakes
        .map((m) => callout("WARNING", `**${m.title}**\n\n${m.symptom}\n\n${m.fix}`))
        .join("\n\n")}`,
    );
  return parts.join("\n\n");
}

/** An exercise as a lesson: the task, where to start, and the model solution (ADR 0165). */
function exerciseBody(x: KitBlockBody["exercises"][number], w: (typeof WORDS)[TextLocale]): string {
  const start = Object.entries(x.starter);
  return [
    x.task.trim(),
    ...(start.length ? [`## ${w.start}\n\n${start.map(([n, c]) => fence(n, c)).join("\n\n")}`] : []),
    `## ${w.solution}\n\n${Object.entries(x.solution)
      .map(([n, c]) => fence(n, c))
      .join("\n\n")}`,
  ].join("\n\n");
}

/** A question's words and, when they hold a code block, the code beside them (ADR 0599). */
function withCode(written: string): Pick<QuizQuestion, "prompt" | "media"> {
  const { prompt, media } = codeBesideQuestion(written);
  return { prompt: prompt.slice(0, 1000), ...(media ? { media } : {}) };
}

/** The questions of a module's blocks as a quiz's; code in a question's words is shown beside it. */
export function quizQuestions(questions: KitBlockBody["questions"]): QuizQuestion[] {
  return questions.slice(0, 50).map((q, i) => ({
    id: `q${i + 1}`,
    ...withCode(q.prompt),
    options: q.options.map((text, o) => ({ id: `o${o + 1}`, text: text.slice(0, 500) })),
    correctOptionIds: q.correct.filter((c) => c < q.options.length).map((c) => `o${c + 1}`),
    explanation: q.why.slice(0, 2000),
  }));
}

/**
 * Writes the draft course. `owner`: the platform's academy, or an organisation with the trainer
 * who asked. Returns the course and the blocks left out (no approved version).
 */
export async function courseFromKit(
  sql: Sql,
  topicId: string,
  owner: { tenantId: string; authorId: string },
  // A person's own course on request also takes drafts that passed every check (ADR 0251, only for that course).
  // `pictures`: where an organisation's kept pictures are read from (ADR 0409); without it, a lesson shows their words only.
  opts: { alsoVersions?: ReadonlySet<string>; pictures?: { keyring: Keyring; store: ObjectStore } } = {},
): Promise<{ courseId: string; lessons: number; skipped: string[] }> {
  const also = [...(opts.alsoVersions ?? [])];
  const [topic] = await sql<
    {
      title: string;
      description: string;
      language: string;
      workPath: string;
      plan: { goal?: string; objectives?: { objectives?: { text: string }[] } } | null;
    }[]
  >`
    select title, description, language, work_path, plan from kit_topics where id = ${topicId}
  `;
  if (!topic) throw notFound("topic");
  // The newest approved base version of each block, else the newest of the drafts it may also take.
  const rows = await sql<
    {
      moduleTitle: string;
      blockKey: string;
      blockTitle: string;
      minutes: number;
      versionId: string;
      body: KitBlockBody | null;
      brief: string;
      optional: boolean;
    }[]
  >`
    select m.title as module_title, b.key as block_key, b.title as block_title, b.minutes, v.id as version_id, v.body,
      b.brief,
      -- A block that teaches only competencies the topic doesn't require becomes a proposed deep dive (ADR 0559).
      coalesce((select bool_and(not k.mandatory) from kit_block_competencies bc
                join kit_competencies k on k.id = bc.competency_id where bc.block_id = b.id), false) as optional
    from kit_modules m join kit_module_blocks mb on mb.module_id = m.id join kit_blocks b on b.id = mb.block_id
    left join lateral (
      select v.id, v.body from kit_block_versions v
      where v.block_id = b.id and ((v.variant = 'base' and v.status = 'approved') or v.id = any(${also}::uuid[]))
      order by (v.variant = 'base' and v.status = 'approved') desc, v.content_version desc limit 1
    ) v on true
    where m.topic_id = ${topicId}
    order by m.position, m.key, mb.position
  `;
  const usable = rows.filter((r) => r.body);
  if (!usable.length)
    throw new HttpError(409, "kit_nothing_approved", "no block of the topic's modules has an approved version yet");
  const w = WORDS[textLocale(topic.language)] ?? WORDS.en;
  const skipped = [...new Set(rows.filter((r) => !r.body).map((r) => r.blockKey))];
  const modules = new Map<string, typeof usable>();
  for (const r of usable) modules.set(r.moduleTitle, [...(modules.get(r.moduleTitle) ?? []), r]);
  let lessons = 0;
  const courseId = await sql.begin(async (raw) => {
    const tx = raw as unknown as Tx;
    const goal = topic.plan?.goal ?? topic.description;
    const objectives = topic.plan?.objectives?.objectives?.map((o) => o.text) ?? [];
    const summary = [goal, ...(objectives.length ? ["", ...objectives.map((o) => `- ${o}`)] : [])]
      .join("\n")
      .trim()
      .slice(0, 2000);
    const course = await catalog.createCourse(tx, {
      tenantId: owner.tenantId,
      title: topic.title.slice(0, 200),
      summary,
      createdBy: owner.authorId,
    });
    await tx`update courses set ai_generated = true where id = ${course.id}`;
    await appendEvent(
      tx,
      owner.tenantId,
      "course.created",
      { courseId: course.id, title: course.title, createdBy: owner.authorId },
      `courses/${course.id}`,
    );
    for (const [title, blocks] of modules) {
      const module = await catalog.addModule(tx, {
        tenantId: owner.tenantId,
        courseId: course.id,
        title: title.slice(0, 200),
      });
      const place = { tenantId: owner.tenantId, courseId: course.id, moduleId: module.id };
      const kit = { topicId, givenOnly: topic.workPath !== "org_internal", pictures: opts.pictures, sql };
      const main = blocks.filter((b) => !b.optional);
      for (const b of main) lessons += await addBlock(tx, place, kit, { ...b, body: b.body! }, w);
      for (const b of blocks.filter((x) => x.optional))
        lessons += await addBlock(tx, await proposedDeepDive(tx, place, b), kit, { ...b, body: b.body! }, w);
      await addModuleQuiz(tx, place, title, quizQuestions(main.flatMap((b) => b.body!.questions)), w);
    }
    // The lessons' documents limit who may take the course (ADR 0515).
    await settleCourseKnowledge(tx, course.id, topicId);
    return course.id as string;
  });
  return { courseId, lessons, skipped };
}

/** The quiz at the end of a module, of its main-path blocks' questions; none without questions. */
async function addModuleQuiz(
  tx: Tx,
  place: { tenantId: string; moduleId: string },
  title: string,
  questions: QuizQuestion[],
  w: (typeof WORDS)[TextLocale],
) {
  if (!questions.length) return;
  const quiz = QuizContent.parse({ questions });
  await catalog.addLearningObject(tx, {
    tenantId: place.tenantId,
    moduleId: place.moduleId,
    type: "quiz",
    title: `${w.quiz}: ${title}`.slice(0, 200),
    durationSeconds: 60 * quiz.questions.length,
    skillTags: [],
    content: validateContent("quiz", quiz),
  });
}

/**
 * A proposed deep dive at the end of a module (ADR 0559), for a block that teaches only competencies the topic
 * doesn't require: a trainer takes it over or throws it away before the course is published. Where its lessons go.
 */
async function proposedDeepDive(
  tx: Tx,
  place: { tenantId: string; courseId: string; moduleId: string },
  b: { blockTitle: string; brief: string },
): Promise<{ tenantId: string; courseId: string; moduleId: string }> {
  const way = await catalog.addModule(tx, {
    tenantId: place.tenantId,
    courseId: place.courseId,
    title: b.blockTitle.slice(0, 200),
  });
  const pointId = await catalog.addBranchPoint(tx, {
    tenantId: place.tenantId,
    courseId: place.courseId,
    kind: "deepening",
    anchorModuleId: place.moduleId,
    anchorLearningObjectId: null,
    proposed: true,
  });
  await catalog.setWay(tx, way.id, { branchPointId: pointId, teaser: b.brief.slice(0, 500) });
  return { ...place, moduleId: way.id };
}

/**
 * A block's lessons in a module: its lesson, standing on the knowledge its version was written
 * from (ADR 0515), and its exercises. How many lessons (not exercises) it added.
 */
async function addBlock(
  tx: Tx,
  place: { tenantId: string; courseId: string; moduleId: string },
  kit: {
    topicId: string;
    givenOnly: boolean;
    pictures: { keyring: Keyring; store: ObjectStore } | undefined;
    sql: Sql;
  },
  b: { blockTitle: string; minutes: number; versionId: string; body: KitBlockBody },
  w: (typeof WORDS)[TextLocale],
): Promise<number> {
  const lesson = await catalog.addLearningObject(tx, {
    tenantId: place.tenantId,
    moduleId: place.moduleId,
    type: "reading",
    title: b.blockTitle.slice(0, 200),
    durationSeconds: Math.max(60, b.minutes * 60),
    skillTags: [],
    // Pictures of the organisation's own material it shows become the course's lesson pictures (ADR 0409).
    content: validateContent("reading", {
      body: await lessonPictures(
        // Rows in the transaction that makes the course (ADR 0562).
        kit.pictures ? { sql: kit.sql, ...kit.pictures, within: tx } : null,
        place.tenantId,
        place.courseId,
        lessonBody(b.body, w),
        { id: kit.topicId, givenOnly: kit.givenOnly },
      ),
    }),
  });
  await linkLessonKnowledge(tx, { ...place, learningObjectId: lesson.id, versionId: b.versionId });
  for (const x of b.body.exercises) {
    await catalog.addLearningObject(tx, {
      tenantId: place.tenantId,
      moduleId: place.moduleId,
      type: "reading",
      title: `${w.exercise}: ${x.title}`.slice(0, 200),
      durationSeconds: 900,
      skillTags: [],
      content: validateContent("reading", { body: exerciseBody(x, w) }),
    });
  }
  return 1;
}

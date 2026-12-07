/**
 * A topic in other languages (ADR 0241). DeepL translates a topic's approved blocks into another
 * language, each as a variant of the base version it comes from; code, commands, addresses and
 * sources stay as they are. A model reads each translation against its original. What it finds
 * serious goes to DeepL once more with the finding as context and is read again; what is still
 * serious leaves the variant a draft for a person. A clean variant takes over the base's runs and
 * proofs (its code and its statements' sources are the same) and is approved. The topic's own texts
 * go to `kit_translations`. Only what is missing or translated from an older original is sent.
 */
import { z } from "zod";
import {
  type ComposeKitCourseRequest,
  KitBlockBody,
  languageName,
  type KitCheckKind,
  type KitLanguage,
  type StartKitTranslationRequest,
} from "@academy/contracts";
import { type Sql } from "../db/client.js";
import { HttpError, notFound } from "../errors.js";
import { AtCap, courseGate } from "./cap.js";
import type { JobRow, Stage } from "./factory.js";
import { teachesLanguage } from "./language.js";
import type { ResearchTools } from "./research.js";
import {
  approveVersion,
  composeCourse,
  createVersion,
  recordKitCheck,
  textHash,
  textKey,
  updateVersion,
} from "./store.js";
import { Translator, Part, partsOf, withParts, translateTexts } from "./translate-parts.js";
import { adaptTexts } from "./translate-adapt.js";
import {
  BaseRow,
  bases,
  blockStates,
  topicTexts,
  textStates,
  translationPrices,
  type KitDeepL,
  orgHasDeepL,
} from "./translate-states.js";

export { bodyParts, withParts } from "./translate-parts.js";
export { translationPrices, translationsView, type KitDeepL, kitDeepL, orgHasDeepL } from "./translate-states.js";

/** A translation job's state: its language, the blocks still to do, what was sent and what was flagged. */
export interface TranslateState {
  language: KitLanguage;
  /** Blocks still to translate, by key; set by the first step. */
  todo?: string[];
  /** Characters sent to DeepL, or written anew by a model (`via`). */
  chars?: number;
  via?: "deepl" | "model";
  /** Blocks left as drafts for a person, and topic texts the check still found serious. */
  flagged?: string[];
  /** Courses to compose in the language once it is translated (ADR 0248), and those composed. */
  then?: ComposeAfter[];
  composed?: { projectKey: string; compositionId: string }[];
}

/** A course waiting for its language: composed by the job's end, with the job's creator as author. */
export interface ComposeAfter {
  projectKey: string;
  items: z.output<typeof ComposeKitCourseRequest>["items"];
}

/** A course asked in a language: its author, and the cost cap of a translation job it may need (10 EUR if none). */
export interface CourseInLanguage extends ComposeAfter {
  language: KitLanguage;
  by: string | null;
  costCap?: number | undefined;
}

// ── The sense check ──

const Findings = z.object({
  problems: z.array(
    z.object({
      path: z.string().describe("The text's path as given"),
      severity: z.enum(["high", "low"]),
      problem: z.string().describe("What is wrong, in English"),
    }),
  ),
  notes: z.string(),
});
type Finding = z.infer<typeof Findings>["problems"][number];

/** How a sense check reads: the languages, what is checked, the language taught and the provider to avoid. */
interface SenseCheckOptions {
  from: KitLanguage;
  to: KitLanguage;
  where: string;
  taught: string | null;
  avoid: string | null;
}

async function senseCheck(
  t: ResearchTools,
  job: JobRow,
  pairs: { path: string; original: string; translation: string }[],
  { from, to, where, taught, avoid }: SenseCheckOptions,
) {
  const name = taught ? languageName(taught.slice(0, 2)) : null;
  const out = await t.ask(job, "translate", avoid, {
    system: [
      name
        ? `You check ${where} of a ${name} course, rewritten by another model for learners whose own language is ${languageName(to)} instead of ${languageName(from)}. Read each text against its original.`
        : `You check a translation of ${where} from ${languageName(from)} into ${languageName(to)}, made by DeepL. Read each translation against its original.`,
      ...(name
        ? [
            `High severity as well: any ${name} that differs from the original, ${name} turned into ${languageName(to)}, or a meaning or explanation of the ${name} that is wrong. A comparison with ${languageName(to)} instead of ${languageName(from)}, and mistakes speakers of ${languageName(to)} make, are right: that is what was asked.`,
          ]
        : []),
      "High severity: the meaning changed or is wrong, a part is missing or added, a technical term is translated where it must stay (a command, a keyword, a product, an API name), code, numbers, versions or units changed, a statement says something else than the original, or the text is in another language.",
      "Low severity: style, a smoother wording, a term that is right but unusual.",
      "Code in backticks and code blocks must be exactly as in the original. Give every problem with the path of its text; give nothing for a translation that is right.",
    ].join("\n"),
    prompt: pairs.map((p) => `### ${p.path}\nOriginal:\n${p.original}\n\nTranslation:\n${p.translation}`).join("\n\n"),
    schema: Findings,
  });
  return { ...out, problems: out.value.problems.filter((p) => pairs.some((x) => x.path === p.path)) };
}

/** DeepL once more for what the check found serious, with the finding as context, then read again. */
async function translateChecked(
  t: ResearchTools,
  job: JobRow,
  tr: Translator,
  texts: readonly Part[],
  opts: { target: KitLanguage; source: KitLanguage; context: string; where: string },
): Promise<{
  parts: Part[];
  high: Finding[];
  low: Finding[];
  by: { provider: string; model: string };
  author: { provider: string; model: string };
  notes: string;
}> {
  const sizeOf = (ps: readonly Part[]) => ps.reduce((n, p) => n + p.text.length, 0);
  let author = { provider: "DeepL", model: "quality_optimized" };
  /** One pass over some texts: DeepL (paid by its characters), or the model (paid as a factory call). */
  const pass = async (ps: readonly Part[], context: string): Promise<{ parts: Part[]; broken: string[] }> => {
    job.state.translate!.chars = (job.state.translate!.chars ?? 0) + sizeOf(ps);
    if (tr.kind === "model") {
      const out = await adaptTexts(t, job, ps, { ...opts, context }, tr.taught);
      author = { provider: out.provider, model: out.model };
      return out;
    }
    const eur = sizeOf(ps) * tr.eurPerChar;
    if (Number(job.costEur) + eur > Number(job.costCapEur)) throw new AtCap(eur);
    const { room } = await courseGate(t.sql, job.topicId, job.id);
    if (room !== null && eur > room) throw new AtCap(eur, true);
    const out = await translateTexts(tr.deepl, ps, { ...opts, context });
    await t.spend(job, out.chars * tr.eurPerChar);
    return out;
  };
  const taught = tr.kind === "model" ? tr.taught : null;
  // The check is by another provider than the model that wrote it (DeepL is none).
  const avoid = () => (tr.kind === "model" ? author.provider : null);
  const first = await pass(texts, opts.context);
  const byPath = new Map(first.parts.map((p) => [p.path, p.text]));
  const original = new Map(texts.map((p) => [p.path, p.text]));
  const pairs = (paths: Iterable<string>) =>
    [...paths].map((path) => ({ path, original: original.get(path)!, translation: byPath.get(path)! }));
  const brokenNote =
    tr.kind === "model"
      ? "The model gave no text for it; the original was kept."
      : "Code, a command or an address came back changed; the original was kept.";
  const broken = first.broken.map((path) => ({ path, severity: "high" as const, problem: brokenNote }));
  let check = await senseCheck(t, job, pairs(byPath.keys()), {
    from: opts.source,
    to: opts.target,
    where: opts.where,
    taught,
    avoid: avoid(),
  });
  let high = [...broken, ...check.problems.filter((p) => p.severity === "high")];
  const low = check.problems.filter((p) => p.severity === "low");
  if (high.length > 0) {
    const again = [...new Set(high.map((h) => h.path))];
    for (const path of again) {
      const said = high
        .filter((h) => h.path === path)
        .map((h) => h.problem)
        .join(" ");
      const second = await pass(
        [{ path, text: original.get(path)! }],
        `${opts.context}\nA reviewer found in an earlier translation of this text: ${said}`,
      );
      if (second.broken.length === 0) byPath.set(path, second.parts[0]!.text);
    }
    check = await senseCheck(t, job, pairs(again), {
      from: opts.source,
      to: opts.target,
      where: opts.where,
      taught,
      avoid: avoid(),
    });
    high = check.problems.filter((p) => p.severity === "high");
  }
  return {
    parts: [...byPath].map(([path, text]) => ({ path, text })),
    high,
    low,
    by: { provider: check.provider, model: check.model },
    author,
    notes: check.value.notes,
  };
}

const orgDeepLMissing = () =>
  new HttpError(
    409,
    "kit_deepl_not_connected",
    "your organisation hasn't connected DeepL: connect it under Admin → Integrations, and this topic is translated with your own DeepL account",
  );

/** A translation job for one language of a topic. */
export async function startKitTranslation(
  sql: Sql,
  topicId: string,
  body: z.output<typeof StartKitTranslationRequest>,
  by: string | null,
  then: ComposeAfter[] = [],
): Promise<string> {
  const [topic] = await sql<
    { language: KitLanguage; targetLanguage: string | null; cefr: string | null; tenantId: string | null }[]
  >`
    select language, target_language, cefr, tenant_id from kit_topics where id = ${topicId}
  `;
  if (!topic) throw notFound("topic");
  if (body.language === topic.language)
    throw new HttpError(400, "validation_failed", "language: the topic is written in it already");
  // A language course is explained in another language (ADR 0256); explained in the language it teaches it is another course.
  if (teachesLanguage(topic) && topic.targetLanguage.slice(0, 2) === body.language) {
    throw new HttpError(409, "kit_translation_language_taught", "a course is not explained in the language it teaches");
  }
  // An organisation's topic goes to its own DeepL account, never the platform's (ADR 0266); a language course's model needs none.
  if (topic.tenantId && !teachesLanguage(topic) && !(await orgHasDeepL(sql, topic.tenantId))) throw orgDeepLMissing();
  const [busy] =
    await sql`select 1 from kit_jobs where topic_id = ${topicId} and kind = 'translate' and status in ('queued', 'running', 'waiting') and state->'translate'->>'language' = ${body.language}`;
  if (busy) throw new HttpError(409, "kit_job_running", `a translation into ${body.language} is running already`);
  // oxlint-disable-next-line unicorn/no-thenable -- the job's stored state names the follow-up languages `then`
  const state = { translate: { language: body.language, ...(then.length ? { then } : {}) } };
  const [job] = await sql<{ id: string }[]>`
    insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, created_by)
    values (${topicId}, 'translate', 'collect', ${sql.json(state as never)}, ${body.costCap}, false, ${by})
    returning id
  `;
  return job!.id;
}

/**
 * A course in a language (ADR 0248): composed right away when the topic is translated into it,
 * else a translation job that composes it at its end. Refused when translating can't help: a
 * block without an approved base version, or the topic's own language missing something.
 * Whoever calls it checks that the topic is theirs.
 */
export async function composeInLanguage(
  sql: Sql,
  topicId: string,
  { projectKey, items, language, by, costCap = 0 }: CourseInLanguage,
): Promise<{ compositionId: string } | { jobId: string }> {
  try {
    return { compositionId: await composeCourse(sql, topicId, { key: projectKey, items, by, language }) };
  } catch (e) {
    if (!(e instanceof HttpError) || !["kit_version_missing", "kit_translation_missing"].includes(e.code)) throw e;
    const [topic] = await sql<{ language: KitLanguage }[]>`select language from kit_topics where id = ${topicId}`;
    if (!topic || topic.language === language) throw e;
    // Only an approved base version can be translated.
    const approved = new Set((await bases(sql, topicId)).map((b) => b.key));
    const blocks = ((e.extra?.blocks as string[] | undefined) ?? []).map((b) => b.split(" (")[0]!);
    if (blocks.some((k) => !approved.has(k))) throw e;
    return { jobId: await startKitTranslation(sql, topicId, { language, costCap }, by, [{ projectKey, items }]) };
  }
}

/** At a translation job's end: the courses waiting for the language, each composed or why not. */
async function composeWaiting(t: ResearchTools, job: JobRow, st: TranslateState): Promise<void> {
  if (!st.then?.length) return;
  const [row] = await t.sql<{ createdBy: string | null }[]>`select created_by from kit_jobs where id = ${job.id}`;
  for (const c of st.then) {
    try {
      const compositionId = await composeCourse(t.sql, job.topicId, {
        key: c.projectKey,
        items: c.items,
        by: row?.createdBy ?? null,
        language: st.language,
      });
      st.composed = [...(st.composed ?? []), { projectKey: c.projectKey, compositionId }];
      await t.note(job, "texts", `the course of project ${c.projectKey} composed in ${languageName(st.language)}`);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      await t.note(job, "texts", `the course of project ${c.projectKey} not composed: ${e.message}`);
    }
  }
}

// ── The job's steps ──

const CARRIED: KitCheckKind[] = ["execution", "claims", "security"];

/** One step of a translation job: what to do, one block, then the topic's texts. */
export async function translateStep(t: ResearchTools, job: JobRow, deeplOf: KitDeepL): Promise<Stage | null> {
  const st = job.state.translate;
  if (!st) throw new HttpError(400, "validation_failed", "a translation job without a language");
  const [topic] = await t.sql<
    { language: KitLanguage; title: string; targetLanguage: string | null; cefr: string | null }[]
  >`
    select language, title, target_language, cefr from kit_topics where id = ${job.topicId}
  `;
  if (!topic) throw notFound("topic");
  const tr = await translatorFor(t, job, topic, deeplOf);
  const base = await bases(t.sql, job.topicId);

  if (job.stage === "collect") return collectBlocks(t, job, { st, tr, base });

  if (job.stage === "blocks") {
    const key = st.todo?.[0];
    const b = base.find((x) => x.key === key);
    if (b) {
      const flagged = await translateBlock(t, job, b, { tr, topic, language: st.language });
      if (flagged) st.flagged = [...(st.flagged ?? []), b.key];
    }
    st.todo = (st.todo ?? []).slice(1);
    return st.todo.length ? "blocks" : "texts";
  }

  if (job.stage === "texts") {
    await translateTopicTexts(t, job, { st, tr, topic });
    return null;
  }
  return null;
}

/** Who translates the job: the model for a language course, else DeepL (the organisation's own for its topic). */
async function translatorFor(
  t: ResearchTools,
  job: JobRow,
  topic: { targetLanguage: string | null; cefr: string | null },
  deeplOf: KitDeepL,
): Promise<Translator> {
  if (teachesLanguage(topic)) return { kind: "model", taught: topic.targetLanguage };
  const deepl = await deeplOf(job.tenantId);
  if (!deepl)
    throw job.tenantId
      ? orgDeepLMissing()
      : new HttpError(409, "deepl_missing", "the platform has no DeepL key (Admin console → AI → DeepL)");
  return { kind: "deepl", deepl, eurPerChar: (await translationPrices(t.sql)).deepl / 1_000_000 };
}

/** The collect stage: the approved blocks still to translate (missing, stale or an unchecked draft). */
async function collectBlocks(
  t: ResearchTools,
  job: JobRow,
  { st, tr, base }: { st: TranslateState; tr: Translator; base: BaseRow[] },
): Promise<Stage> {
  st.via = tr.kind;
  const states = (await blockStates(t.sql, job.topicId, base)).get(st.language);
  st.todo = base
    .filter((b) => {
      const s = states?.get(b.key);
      return !s || s.state === "missing" || s.state === "stale" || (s.state === "draft" && !s.checked);
    })
    .map((b) => b.key);
  await t.note(
    job,
    "collect",
    `${st.todo.length} of ${base.length} approved blocks to translate into ${languageName(st.language)}`,
  );
  return st.todo.length ? "blocks" : "texts";
}

/** The texts stage: the topic's own texts translated and checked, then the waiting courses composed. */
async function translateTopicTexts(
  t: ResearchTools,
  job: JobRow,
  { st, tr, topic }: { st: TranslateState; tr: Translator; topic: { language: KitLanguage; title: string } },
): Promise<void> {
  const texts = await topicTexts(t.sql, job.topicId);
  const s = (await textStates(t.sql, job.topicId, texts)).get(st.language);
  const due = s ? [...s.stale, ...s.missing] : texts;
  if (due.length) {
    const out = await translateChecked(
      t,
      job,
      tr,
      due.map((e) => ({ path: textKey(e), text: e.text })),
      {
        target: st.language,
        source: topic.language,
        context: `The course "${topic.title}" of an online learning platform: names and descriptions of its competencies, modules, projects and milestones.`,
        where: `the frame of the course "${topic.title}"`,
      },
    );
    const byKey = new Map(out.parts.map((p) => [p.path, p.text]));
    for (const e of due) {
      await t.sql`
        insert into kit_translations (topic_id, language, kind, ref, field, text, source_hash)
        values (${job.topicId}, ${st.language}, ${e.kind}, ${e.ref}, ${e.field}, ${byKey.get(textKey(e)) ?? e.text}, ${textHash(e.text)})
        on conflict (topic_id, language, kind, ref, field) do update set text = excluded.text, source_hash = excluded.source_hash, updated_at = now()
      `;
    }
    if (out.high.length) st.flagged = [...(st.flagged ?? []), ...out.high.map((h) => h.path)];
    await t.note(
      job,
      "texts",
      `${due.length} texts of the topic translated${out.high.length ? `; ${out.high.length} still found serious: ${out.high.map((h) => `${h.path}: ${h.problem}`).join("; ")}` : ""}`,
    );
  }
  await t.note(
    job,
    "texts",
    tr.kind === "deepl"
      ? `${st.chars ?? 0} characters sent to DeepL`
      : `${st.chars ?? 0} characters written anew for speakers of ${languageName(st.language)}`,
  );
  await composeWaiting(t, job, st);
}

/** A block's translation: who translates, the topic it belongs to and the language. */
interface BlockTranslation {
  tr: Translator;
  topic: { language: KitLanguage; title: string };
  language: KitLanguage;
}

/** One block: translated, checked, saved as the variant; approved when the check found nothing serious. True: it waits for a person. */
async function translateBlock(
  t: ResearchTools,
  job: JobRow,
  b: BaseRow,
  { tr, topic, language }: BlockTranslation,
): Promise<boolean> {
  const out = await translateChecked(t, job, tr, partsOf(b.body, tr.kind === "model" ? tr.taught : null), {
    target: language,
    source: topic.language,
    context: `A teaching block "${b.title}" of the course "${topic.title}" of an online learning platform. Commands, code and product names stay as they are.`,
    where: `the teaching block "${b.title}"`,
  });
  const body = withParts(b.body, out.parts);
  const valid = KitBlockBody.safeParse(body);
  const high = [...out.high];
  if (!valid.success)
    high.push({
      path: valid.error.issues[0]?.path.join(".") ?? "",
      severity: "high",
      problem: `too long or malformed after the translation: ${valid.error.issues[0]?.message ?? ""}`,
    });
  const author = out.author;
  const [draft] = await t.sql<{ id: string }[]>`
    select id from kit_block_versions where based_on = ${b.versionId} and variant = 'translation' and language = ${language} and status = 'draft'
  `;
  let versionId: string;
  if (draft) {
    await updateVersion(t.sql, draft.id, { author, body });
    versionId = draft.id;
  } else
    versionId = await createVersion(
      t.sql,
      job.topicId,
      b.key,
      { variant: "translation", basedOn: b.versionId, language, author, body },
      null,
    );
  const passed = high.length === 0;
  await recordKitCheck(t.sql, versionId, "review", {
    by: out.by,
    passed,
    notes: (out.notes || (passed ? "The translation says what the original says." : "")).slice(0, 2000),
    results: [...high, ...out.low].slice(0, 40).map((p, n) => ({
      key: `issue-${n + 1}`,
      passed: p.severity !== "high",
      note: `${p.path}: ${p.problem}`.slice(0, 600),
    })),
  });
  // The code, its runs and the statements' sources are the base version's: their checks hold for the translation too.
  for (const kind of CARRIED) {
    const c = b.checks[kind];
    if (c)
      await recordKitCheck(t.sql, versionId, kind, {
        by: c.by,
        passed: c.passed,
        notes: `From the base version: ${c.notes}`.slice(0, 2000),
        results: c.results,
      });
  }
  if (passed) {
    try {
      await approveVersion(t.sql, versionId, null);
      await t.note(job, "blocks", `${b.key}: translated and approved`);
      return false;
    } catch (err) {
      await t.note(
        job,
        "blocks",
        `${b.key}: translated, not approved: ${err instanceof Error ? err.message : String(err)}`,
      );
      return true;
    }
  }
  await t.note(
    job,
    "blocks",
    `${b.key}: translated; waits for a person: ${high.map((h) => `${h.path}: ${h.problem}`).join("; ")}`.slice(0, 480),
  );
  return true;
}

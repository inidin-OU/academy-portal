/**
 * The research agent (ADR 0185). Research is not a phase at the start: any step that needs to know
 * something to get its result right asks the agent, whether it is understanding a law before the
 * course is planned, a current version while structuring, or the facts of a block while writing it.
 * The agent answers from earlier answers on the topic where it can. Otherwise it reads the sources of
 * the register that answered a question like it before (ADR 0228); when they don't answer it, the
 * source agent searches for sources and lets in what clearly may be used, and the answer reads those
 * from the register. Pages are read under the sites' rules (robots.txt, TDM reservations) and nothing
 * of them is kept; the answer's sources go into the register with the question. What it can't find
 * stays unanswered, never guessed. Its first purpose is validation: the claims check of the block
 * factory proves the course's statements with it.
 */
import { frame } from "../ai/material.js";
import { z } from "zod";
import type { KitResearchSource, KitResearchView, KitSourceStatus } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { JobRow, JobTools } from "./factory.js";
import { ensureGiven, pickGiven, sourcesOnly } from "./given.js";
import { scoutSources } from "./scout.js";
import { admitted, approveSource, knownSources, rememberSources } from "./sources-register.js";
import { pathRules } from "./paths.js";
import { jobDay } from "./job-day.js";
import {
  keepKnowledge,
  reuseKnowledge,
  watchKnowledge,
  type KnowledgePassageRef,
  type KnowledgeRead,
} from "./knowledge-links.js";
import { markOwn } from "./own-material.js";
import { debugIgnored, warnIgnored } from "../logging/ignored.js";
export { markOwn } from "./own-material.js";

const MAX_QUESTIONS = 4;
const MAX_PAGES = 5;
const PAGE_CHARS = 15_000;
/** How long an answer serves later steps of the topic. */
const KEEP_DAYS = 30;

/** A question a step asks, and why it needs the answer. */
export interface ResearchRequest {
  question: string;
  why: string;
}

/** A question's answer from sources (null when none answered it), with the sources and pages read. */
export interface ResearchAnswer extends ResearchRequest {
  answer: string | null;
  sources: KitResearchSource[];
  /** The pages read, for the steps that check against them. */
  pages: Record<string, { title: string | null; text: string }>;
}

/** What the research reads with: web search, the reader, knowledge providers and the organisation's knowledge. */
export interface ResearchDeps {
  /** The platform's web search; null when no search account is set up. */
  search:
    | ((
        q: string,
        language: string,
      ) => Promise<{ hits: { url: string; title: string; snippet?: string }[]; costEur: number }>)
    | null;
  /** Reads a page under the sites' rules; null when it can't be read. */
  read: (
    url: string,
    language: string,
  ) => Promise<{
    title: string | null;
    text: string;
    trust: string;
    license: string;
    /** Its owner's own material: a course may quote it (ADR 0402, 0404). */ own?: boolean;
  } | null>;
  /**
   * Knowledge providers by API (ADR 0232): the platform's, or an organisation's for its topics (ADR 0245); results with their
   * text (held for reading) and their contract.
   */
  providers?: (
    query: string,
    language: string,
    tenantId?: string | null,
  ) => Promise<
    {
      url: string;
      title: string;
      provider: {
        name: string;
        rights: string;
        duties: string[];
        cautions: string | null;
        termsUrl: string | null;
        trust: string;
      };
    }[]
  >;
  /**
   * An organisation's knowledge sources, searched with the rights of the person who started the job (ADR 0245): passages
   * with the document's link and title.
   */
  orgKnowledge?: (
    tenantId: string,
    accountId: string | null,
    query: string,
    /** Only the sources the topic may read (ADR 0402): given to it, and with `givenOnly` false also those given to no topic. */
    kitTopic?: { id: string; givenOnly: boolean },
  ) => Promise<
    {
      url: string;
      title: string;
      text: string;
      origin?: string | null;
      /** The passage's document, so a course knows what it stands on (ADR 0515). */
      document?: KnowledgePassageRef | null;
    }[]
  >;
  /** The addresses a page links to on its own site, for a section a person gave (ADR 0230). */
  links?: (url: string) => Promise<string[]>;
}

/** The day the steps name as today (job-day.ts); the planner takes it from here. */
export { jobDay };
/** The job's tools with the research's, and how a job pays for a search. */
export type ResearchTools = JobTools & ResearchDeps & { spend: (job: JobRow, eur: number) => Promise<void> };

const Needs = z.object({ questions: z.array(z.object({ question: z.string(), why: z.string() })) });
const Answer = z.object({
  found: z.boolean(),
  answer: z
    .string()
    .describe(
      "The answer from the pages, precise, in your own words (a version number or a law's section exactly; the wording itself goes in the quote)",
    ),
  sources: z.array(
    z.object({ url: z.string(), quote: z.string().describe("The page's own words the answer rests on") }),
  ),
});

/**
 * What a step must look up before it can do its work well: only what can't be relied on from
 * knowledge (a law's exact text and its context, current versions, recent changes and advisories,
 * official guidance). Empty when nothing.
 */
export async function researchNeeds(
  t: ResearchTools,
  job: JobRow,
  step: string,
  situation: string,
): Promise<ResearchRequest[]> {
  const given = (await ensureGiven(t, job)).length > 0;
  if (!t.search && !given) return [];
  const out = await t.ask(job, "research", null, {
    system: [
      "You decide what a step of building a course must look up before it can do its work well. Ask only for what can't be relied on from knowledge: the exact text and context of a law, regulation or standard; current versions, releases and end of support; recent changes, security advisories, court decisions or official guidance; facts that may have changed since your training. Ask nothing that general knowledge answers reliably. At most four precise questions, each with why the step needs it; none when nothing.",
      given
        ? "The course is built from material a person gave (ADR 0230): also ask what the step needs to know from it, e.g. what it says about a feature, a setting or a procedure, so the course teaches what the material says."
        : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    prompt: `The step: ${step}\n\nWhat it works on:\n${situation.slice(0, 20_000)}\n\nToday is ${await jobDay(t.sql, job)}.`,
    schema: Needs,
  });
  return out.value.questions.slice(0, MAX_QUESTIONS);
}

/** Answers the questions for a step, earlier answers on the topic first; each answer kept with its sources. */
export async function research(
  t: ResearchTools,
  job: JobRow,
  stage: string,
  requests: ResearchRequest[],
  language: string,
): Promise<ResearchAnswer[]> {
  const answers: ResearchAnswer[] = [];
  // The organisation's documents the pages came from, kept for the job (ADR 0515).
  const read: KnowledgeRead = new Map();
  const watched = watchKnowledge(t, read);
  for (const r of requests.slice(0, MAX_QUESTIONS)) {
    const [kept] = await t.sql<{ answer: string; sources: KitResearchSource[]; jobId: string | null }[]>`
      select answer, sources, job_id from kit_research
      where topic_id = ${job.topicId} and lower(question) = lower(${r.question}) and answer is not null and created_at > now() - ${`${KEEP_DAYS} days`}::interval
      order by created_at desc limit 1
    `;
    // An earlier answer serves only with the sources of it that are in the register now.
    const sources = kept ? await registered(t.sql, kept.sources) : [];
    if (kept && sources.length) {
      answers.push({ ...r, answer: kept.answer, sources, pages: {} });
      await reuseKnowledge(
        t.sql,
        job,
        kept.jobId,
        sources.map((s) => s.url),
      );
      continue;
    }
    const answer = await findOut(watched, job, stage, r, language);
    await keepKnowledge(t.sql, job, read, answer.pages);
    read.clear();
    answers.push(answer);
  }
  const found = answers.filter((a) => a.answer).length;
  if (answers.length)
    await t.note(job, stage, `research: ${found} of ${answers.length} question(s) answered from sources`);
  return answers;
}

async function findOut(
  t: ResearchTools,
  job: JobRow,
  stage: string,
  r: ResearchRequest,
  language: string,
): Promise<ResearchAnswer> {
  const rules = pathRules(job.workPath);
  const asked = { stage, r, language };
  const run = researchRun(t, job, asked, rules);
  const { pages, readAll, answerFrom, keep, before } = run;
  // What a person gave the topic first (ADR 0230); with "only these sources", nothing else.
  const given = await ensureGiven(t, job);
  if (given.length) {
    await readAll(pickGiven(given, r.question));
    if (Object.keys(pages).length) {
      const first = await answerFrom();
      if (first.answer) {
        await keep(first.answer, first.sources, Number(job.costEur) - before);
        await t.note(job, stage, `research: answered from the given sources`);
        return { ...r, ...first, pages };
      }
    }
  }
  // An organisation's public course reads its own knowledge only where it was given to the topic (ADR 0402); its internal course searches all it may below.
  if (job.tenantId && rules.register) {
    for (const url of Object.keys(pages)) delete pages[url];
    if (await ownKnowledge(t, job, r.question, true, run)) {
      const first = await answerFrom();
      if (first.answer) {
        await keep(first.answer, first.sources, Number(job.costEur) - before);
        await t.note(job, stage, `research: answered from the organisation's own knowledge given to the topic`);
        return { ...r, ...first, pages };
      }
    }
  }
  if (await sourcesOnly(t.sql, job.topicId)) {
    await keep(null, [], Number(job.costEur) - before);
    await t.note(job, stage, `research: not in the given sources, and the course is built only from them`);
    return { ...r, answer: null, sources: [], pages };
  }
  for (const url of Object.keys(pages)) delete pages[url];
  // An organisation's internal course: its knowledge sources, its providers, then the web (ADR 0245).
  if (!rules.register) return orgFindOut(t, job, asked, run);
  // The register next: sources that answered a question like this before.
  await readAll(await knownSources(t.sql, r.question, job.topicId, 3, job.tenantId));
  if (Object.keys(pages).length) {
    const first = await answerFrom();
    if (first.answer) {
      await keep(first.answer, first.sources, Number(job.costEur) - before);
      await t.note(
        job,
        stage,
        `research: answered from the source register (${first.sources.map((s) => new URL(s.url).hostname).join(", ")})`,
      );
      return { ...r, ...first, pages };
    }
  }
  // Not enough there: the source agent looks for sources and lets in what clearly may be used; the answer reads them from the register.
  const scouted = (await scoutSources(t, job, stage, r, language)).filter((url) => !(url in pages));
  if (!scouted.length) {
    await keep(null, [], Number(job.costEur) - before);
    return { ...r, answer: null, sources: [], pages };
  }
  for (const url of Object.keys(pages)) delete pages[url];
  await readAll(scouted);
  if (!Object.keys(pages).length) {
    await keep(null, [], Number(job.costEur) - before);
    return { ...r, answer: null, sources: [], pages };
  }
  const { answer, sources } = await answerFrom();
  await keep(answer, sources, Number(job.costEur) - before);
  return { ...r, answer, sources, pages };
}

/** A question as research asks it: the step's stage and the language its pages are read in. */
interface Asked {
  stage: string;
  r: ResearchRequest;
  language: string;
}

/** What one question's research works with: the pages read and their trust, how it reads, answers and keeps. */
interface ResearchRun {
  pages: ResearchAnswer["pages"];
  trust: Map<string, string>;
  readAll: (urls: string[]) => Promise<void>;
  answerFrom: () => Promise<{ answer: string | null; sources: KitResearchSource[] }>;
  keep: (answer: string | null, found: KitResearchSource[], cost: number) => Promise<void>;
  /** The job's cost when the question was asked. */
  before: number;
}

/** The run of one question: its pages, built empty, and the steps that read into them, answer and keep the answer. */
function researchRun(
  t: ResearchTools,
  job: JobRow,
  { stage, r, language }: Asked,
  rules: ReturnType<typeof pathRules>,
): ResearchRun {
  // The answer is kept in the model's own words; the pages' words stay in the run (ADR 0244), except for an organisation's own course (ADR 0245).
  const keep = async (answer: string | null, found: KitResearchSource[], cost: number) => {
    const sources = rules.keepQuotes ? found : found.map((s) => ({ ...s, quote: "" }));
    await t.sql`
      insert into kit_research (topic_id, job_id, stage, question, why, answer, sources, cost_eur)
      values (${job.topicId}, ${job.id}, ${stage}, ${r.question}, ${r.why}, ${answer}, ${t.sql.json(sources as never)}, ${cost})
    `;
    if (answer) await rememberSources(t.sql, job.topicId, stage, r.question, sources);
  };
  const before = Number(job.costEur);
  const pages: ResearchAnswer["pages"] = {};
  const trust = new Map<string, string>();
  // Only sources in the register are read (ADR 0228); an organisation's internal course reads what it chose, as its own entries (ADR 0245).
  const readAll = async (urls: string[]) => {
    for (const url of urls) {
      if (Object.keys(pages).length >= MAX_PAGES) break;
      if (url in pages) continue;
      const page = await t
        .read(url, language)
        .catch(debugIgnored("kits.page-read", "a page that can't be read is left out", null));
      if (!page) continue;
      if (rules.register ? !(await admitted(t.sql, url, job.tenantId)) : !(await internal(t, job, url, page))) continue;
      pages[url] = { title: page.title, text: page.text.slice(0, PAGE_CHARS) };
      trust.set(url, page.trust);
      if (page.own) markOwn(job, url);
    }
  };
  const answerFrom = async (): Promise<{ answer: string | null; sources: KitResearchSource[] }> => {
    const out = await t.ask(job, "research", null, {
      system:
        "You answer a research question from the given pages only, never from what you know. Write the answer in your own words, never sentences of the pages; quote the pages' own words the answer rests on only in the quote field, for checking. When the pages don't answer it, say so (found: false) instead of guessing. Prefer primary sources (official texts, authorities, official documentation) over secondary ones, and say when they disagree.",
      prompt: `Question: ${r.question}\n\nPages:\n${Object.entries(pages)
        .map(([url, p]) =>
          frame("page", { url, title: p.title ?? "", own: job.state.own?.includes(url) ? "yes" : null }, p.text),
        )
        .join("\n\n")}`,
      schema: Answer,
    });
    const sources = out.value.found
      ? out.value.sources
          .filter((s) => s.url in pages)
          .map((s) => ({
            url: s.url,
            title: pages[s.url]!.title,
            trust: trust.get(s.url) ?? "unknown",
            quote: s.quote.slice(0, 1000),
          }))
      : [];
    return { answer: out.value.found && sources.length ? out.value.answer : null, sources };
  };
  return { pages, trust, readAll, answerFrom, keep, before };
}

/**
 * The organisation's own knowledge for a question, searched with the rights of the person who
 * started the job and only in the sources the topic may read (ADR 0402): given to it, and for an
 * internal topic also those given to none. Its passages become pages of the run. What the
 * organisation declared its own or licensed for keeping is marked: its course may quote it. For a
 * public course its documents become the organisation's own entries of the register, never the
 * shared one's. How many pages it added.
 */
async function ownKnowledge(
  t: ResearchTools,
  job: JobRow,
  question: string,
  givenOnly: boolean,
  { pages, trust }: Pick<ResearchRun, "pages" | "trust">,
): Promise<number> {
  if (!t.orgKnowledge || !job.tenantId) return 0;
  const [by] = await t.sql<{ createdBy: string | null }[]>`select created_by from kit_jobs where id = ${job.id}`;
  const hits = await t
    .orgKnowledge(job.tenantId, by?.createdBy ?? null, question, { id: job.topicId, givenOnly })
    .catch(
      warnIgnored("kits.org-knowledge", "the organisation's knowledge couldn't be searched for this question", []),
    );
  let added = 0;
  for (const h of hits.slice(0, MAX_PAGES)) {
    pages[h.url] = { title: h.title, text: `${pages[h.url]?.text ?? ""}\n${h.text}`.trim().slice(0, PAGE_CHARS) };
    trust.set(h.url, "official");
    added++;
    // A connector's document declares nothing: it is understood and told in own words.
    const origin = h.origin === "own" || h.origin === "licensed_permanent" ? h.origin : "licensed_analysis";
    if (givenOnly) {
      const id = await approveSource(
        t.sql,
        { url: h.url, title: h.title, trust: "official" },
        { kind: "internal", basis: "the organisation's own knowledge, given to this topic" },
        job.tenantId,
      );
      if (id) await t.sql`update kit_sources set origin = ${origin} where id = ${id}`;
    }
    if (origin !== "licensed_analysis") markOwn(job, h.url);
  }
  return added;
}

/** A page an organisation's internal course reads: into its own entries, never the shared register (ADR 0245). */
async function internal(
  t: ResearchTools,
  job: JobRow,
  url: string,
  page: { title: string | null; trust: string; license: string },
): Promise<boolean> {
  if (!job.tenantId) return false;
  const id = await approveSource(
    t.sql,
    { url, title: page.title, trust: page.trust, license: page.license },
    { kind: "internal", basis: "read for the organisation's internal course" },
    job.tenantId,
  );
  return id !== null;
}

/**
 * The research of an organisation's internal course (ADR 0245): what its knowledge sources say,
 * searched with the rights of the person who started the job; else its knowledge providers; else
 * web pages, read as they are and kept as its own entries.
 */
async function orgFindOut(
  t: ResearchTools,
  job: JobRow,
  { stage, r, language }: Asked,
  run: ResearchRun,
): Promise<ResearchAnswer> {
  const { pages, readAll, answerFrom, keep, before } = run;
  const tenantId = job.tenantId!;
  const attempt = async (what: string): Promise<ResearchAnswer | null> => {
    if (!Object.keys(pages).length) return null;
    const found = await answerFrom();
    if (!found.answer) return null;
    await keep(found.answer, found.sources, Number(job.costEur) - before);
    await t.note(job, stage, `research: answered from ${what}`);
    return { ...r, ...found, pages };
  };
  const clear = () => {
    for (const url of Object.keys(pages)) delete pages[url];
  };
  if (t.orgKnowledge && tenantId) {
    await ownKnowledge(t, job, r.question, false, run);
    const answered = await attempt("the organisation's knowledge sources");
    if (answered) return answered;
  }
  clear();
  if (t.providers) {
    const hits = await t
      .providers(r.question, language, tenantId)
      .catch(
        warnIgnored("kits.knowledge-providers", "the knowledge providers couldn't be asked for this question", []),
      );
    await readAll(hits.map((h) => h.url));
    const answered = await attempt("the organisation's knowledge providers");
    if (answered) return answered;
  }
  clear();
  if (t.search) {
    const found = await t.search(r.question, language).catch(() => ({ hits: [], costEur: 0 }));
    await t.spend(job, found.costEur);
    await readAll(found.hits.map((h) => h.url));
    const answered = await attempt("web pages");
    if (answered) return answered;
  }
  await keep(null, [], Number(job.costEur) - before);
  return { ...r, answer: null, sources: [], pages };
}

async function registered(sql: ResearchTools["sql"], sources: KitResearchSource[]): Promise<KitResearchSource[]> {
  const out: KitResearchSource[] = [];
  for (const s of sources) if (await admitted(sql, s.url)) out.push(s);
  return out;
}

/** The answers as a step's prompt reads them. */
export function researchText(answers: ResearchAnswer[]): string {
  if (!answers.length) return "";
  return [
    "Research for this step (from sources; use it, and say where something stays open):",
    ...answers.map((a) =>
      a.answer
        ? `- ${a.question}\n  ${a.answer}\n  Sources: ${a.sources.map((s) => `${s.url} ("${s.quote.slice(0, 200)}")`).join("; ")}`
        : `- ${a.question}\n  Not found in usable sources: don't rely on it, mark it open.`,
    ),
  ].join("\n");
}

/** What the agent found for a topic, newest first. */
export async function topicResearch(sql: Sql, topicId: string): Promise<KitResearchView[]> {
  const rows = await sql<
    {
      id: string;
      stage: string;
      question: string;
      why: string;
      answer: string | null;
      sources: KitResearchSource[];
      prunedAt: Date | null;
      createdAt: Date;
    }[]
  >`
    select id, stage, question, why, answer, sources, pruned_at, created_at from kit_research where topic_id = ${topicId} order by created_at desc limit 200
  `;
  const urls = [...new Set(rows.flatMap((r) => r.sources.map((s) => s.url)))];
  const status = new Map(
    urls.length
      ? (
          await sql<
            { url: string; status: KitSourceStatus }[]
          >`select url, status from kit_sources where url = any(${urls}::text[])`
        ).map((s) => [s.url, s.status])
      : [],
  );
  return rows.map(({ prunedAt, ...r }) => ({
    ...r,
    sources: r.sources.map((s) => ({ ...s, register: status.get(s.url) ?? null })),
    pruned: prunedAt !== null,
    createdAt: r.createdAt.toISOString(),
  }));
}

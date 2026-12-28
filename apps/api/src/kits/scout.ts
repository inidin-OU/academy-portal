/** The source agent: searching for sources on a question and letting in what clearly may be used. */
import { z } from "zod";
import type { JobRow } from "./factory.js";
import type { ResearchRequest, ResearchTools } from "./research.js";
import { takesOver } from "./originality.js";
import { jobDay } from "./job-day.js";
import { ResourcesExhaustedError } from "../ai/provider.js";
import { AtCap, Halted } from "./cap.js";
import { approveSource, rememberSources } from "./sources-register.js";
import { OPEN_LICENSES, type SourceTerms } from "./sources-terms.js";
import { debugIgnored, warnIgnored } from "../logging/ignored.js";

/**
 * The source agent (ADR 0228). A course reads its sources from the register; when that doesn't hold
 * enough for a question, the agent searches the web for sources on it and checks each page: whether
 * it may be read (robots.txt, a TDM reservation: the reader refuses such a page), whether its
 * licence clearly allows use, else whether its site's terms do. Only what clearly may be used goes
 * into the register, with its rights, duties and cautions; the rest is neither used nor kept. The
 * course then reads the sources from the register.
 */

const MAX_HITS = 10;
const MAX_FOUND = 5;
/** Where sites put their terms of use, tried in this order. */
const TERMS_PATHS = ["/terms", "/terms-of-use", "/terms-of-service", "/legal", "/license", "/licence", "/copyright"];
const TERMS_CHARS = 20_000;
/** What of a page its summary is written from. */
const SUMMARY_CHARS = 12_000;

const Queries = z.object({ queries: z.array(z.string()) });
const Terms = z.object({
  allows: z.enum(["yes", "no", "unclear"]).describe("yes only when the terms clearly allow the use asked about"),
  rights: z.string().describe("What the terms allow, in one or two sentences"),
  duties: z.array(z.string()).describe("What the terms ask in return, e.g. naming the source"),
  cautions: z.string().describe("What to watch; empty when nothing"),
});

/** A site's terms of use, when they clearly allow a training company to use its content; null otherwise. */
async function siteTerms(t: ResearchTools, job: JobRow, url: string, language: string): Promise<SourceTerms | null> {
  const origin = new URL(url).origin;
  const host = new URL(url).hostname.replace(/^www\./, "");
  // Another page of the site got in by these terms already.
  const [kept] = await t.sql<
    { rights: string | null; duties: string[]; cautions: string | null; termsUrl: string | null }[]
  >`
    select rights, duties, cautions, terms_url from kit_sources
    where host = ${host} and approval = 'check' and basis like 'terms %' and status in ('ok', 'changed') limit 1
  `;
  if (kept?.rights)
    return { rights: kept.rights, duties: kept.duties, cautions: kept.cautions, termsUrl: kept.termsUrl };
  for (const path of TERMS_PATHS) {
    const page = await t
      .read(`${origin}${path}`, language)
      .catch(debugIgnored("kits.page-read", "a page that can't be read is left out", null));
    if (!page || page.text.length < 200) continue;
    const out = await t.ask(job, "research", null, {
      system:
        "You read a website's terms of use for an education company. Say whether they clearly allow it to use the site's content for commercial training courses: reading the pages, teaching their facts in its own words, and naming the site as the source. yes only when the terms clearly allow it (an open licence, an explicit permission for reuse or commercial use). no when they forbid it or limit use to personal or non-commercial use. unclear in every other case. Then list what they allow, what they ask in return, and what to watch.",
      prompt: `Terms page ${origin}${path}:\n\n${page.text.slice(0, TERMS_CHARS)}`,
      schema: Terms,
    });
    // The first terms page decides: a site doesn't get a second chance with another page.
    if (out.value.allows !== "yes") return null;
    return {
      rights: out.value.rights,
      duties: out.value.duties.slice(0, 10),
      cautions: out.value.cautions.trim() || null,
      termsUrl: `${origin}${path}`,
    };
  }
  return null;
}

const Summary = z.object({
  summary: z
    .string()
    .describe(
      "Two to four sentences in your own words: what the page offers, on which topics, how deep and how current, and what a course can learn from it",
    ),
});

/**
 * What a source of the register offers, in the platform's own words (ADR 0244), once: written from
 * the page now read, and dropped when it takes over words of the page.
 */
export async function describeSource(t: ResearchTools, job: JobRow, url: string, text: string): Promise<void> {
  const [row] = await t.sql<{ summary: string | null }[]>`select summary from kit_sources where url = ${url}`;
  if (!row || row.summary || text.trim().length < 200) return;
  const out = await t
    .ask(job, "research", null, {
      system:
        "You describe a web page for the source register of an education company, in English and in your own words: what it offers, on which topics, how deep and how current, and what a course could learn from it. Never a sentence or phrase of the page, no quotes, no list of its headings.",
      prompt: `Page ${url}:\n\n${text.slice(0, SUMMARY_CHARS)}`,
      schema: Summary,
    })
    .catch(async (err: unknown) => {
      // The cost cap and an account out of credit stop the job as always; any other failure only leaves the summary for later.
      if (err instanceof ResourcesExhaustedError || err instanceof AtCap || err instanceof Halted) throw err;
      await t.note(
        job,
        "sources",
        `no summary of ${url} yet: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`,
      );
      return null;
    });
  if (!out) return;
  const summary = out.value.summary.trim().slice(0, 1200);
  if (!summary || takesOver(summary, text)) return;
  await t.sql`update kit_sources set summary = ${summary}, summary_at = now() where url = ${url} and summary is null`;
}

/** An address to check: its title where a search gave one, and the language it is read in. */
export interface SourceToVet {
  url: string;
  title: string | null;
  language: string;
}

/**
 * Checks one address and lets it into the register when it clearly may be used: true when it is in
 * the register (now or before). `terms`: the sites' terms already read in this run, by host.
 */
export async function vetSource(
  t: ResearchTools,
  job: JobRow,
  { url, title, language }: SourceToVet,
  terms = new Map<string, SourceTerms | null>(),
): Promise<boolean> {
  const [known] = await t.sql<{ status: string }[]>`select status from kit_sources where url = ${url}`;
  if (known && (known.status === "ok" || known.status === "changed")) return true;
  if (known && known.status !== "pending") return false;
  // The reader refuses a page robots.txt or a TDM reservation keeps from us.
  const page = await t
    .read(url, language)
    .catch(debugIgnored("kits.page-read", "a page that can't be read is left out", null));
  if (!page) return false;
  const named = { url, title: page.title ?? title, trust: page.trust, license: page.license };
  if (OPEN_LICENSES.includes(page.license)) {
    await approveSource(t.sql, named, { kind: "check", basis: `licence ${page.license}` });
    await describeSource(t, job, url, page.text);
    return true;
  }
  const host = new URL(url).hostname;
  if (!terms.has(host)) terms.set(host, await siteTerms(t, job, url, language));
  const allowed = terms.get(host);
  if (!allowed) return false;
  await approveSource(t.sql, named, { kind: "check", basis: `terms ${allowed.termsUrl}`, terms: allowed });
  await describeSource(t, job, url, page.text);
  return true;
}

/** Searches sources for a question and lets in what clearly may be used; their addresses, for the course to read from the register. */
export async function scoutSources(
  t: ResearchTools,
  job: JobRow,
  stage: string,
  r: ResearchRequest,
  language: string,
): Promise<string[]> {
  // The platform's knowledge providers first (ADR 0232): their results come in by contract, with its rights and duties.
  const bought: string[] = [];
  for (const h of t.providers
    ? await t
        .providers(r.question, language, job.tenantId)
        .catch(
          warnIgnored("kits.knowledge-providers", "the knowledge providers couldn't be asked for this question", []),
        )
    : []) {
    if (bought.length >= MAX_FOUND) break;
    // An organisation's contract is its own: its results are its entries (ADR 0245).
    const id = await approveSource(
      t.sql,
      { url: h.url, title: h.title, trust: h.provider.trust },
      {
        kind: "contract",
        basis: `contract: ${h.provider.name}`,
        terms: {
          rights: h.provider.rights,
          duties: h.provider.duties,
          cautions: h.provider.cautions,
          termsUrl: h.provider.termsUrl,
        },
      },
      job.tenantId,
    );
    if (id) bought.push(h.url);
  }
  if (bought.length)
    await t.note(job, stage, `source agent: ${bought.length} source(s) from the platform's knowledge providers`);
  if (bought.length >= MAX_FOUND || !t.search) return bought;
  const queries = await t.ask(job, "research", null, {
    system:
      "You turn a research question into web searches that find primary sources: the official text of laws on official portals, authorities and regulators, standards bodies, the official documentation and release notes, vendors' security advisories. Prefer sources under an open licence (Wikipedia, official works, documentation under CC BY). At most three short searches.",
    prompt: `Question: ${r.question}\nWhy it is needed: ${r.why}\nLanguage of the course: ${language}`,
    schema: Queries,
  });
  const seen = new Set<string>();
  const hits: { url: string; title: string }[] = [];
  for (const q of queries.value.queries.slice(0, 3)) {
    const found = await t.search(q, language).catch(() => ({ hits: [], costEur: 0 }));
    await t.spend(job, found.costEur);
    for (const h of found.hits) {
      if (seen.has(h.url)) continue;
      seen.add(h.url);
      hits.push(h);
    }
  }
  const found: string[] = [...bought];
  const terms = new Map<string, SourceTerms | null>();
  let leftOut = 0;
  for (const h of hits.slice(0, MAX_HITS)) {
    if (found.length >= MAX_FOUND) break;
    if (await vetSource(t, job, { url: h.url, title: h.title, language }, terms)) found.push(h.url);
    else leftOut++;
  }
  await t.note(
    job,
    stage,
    `source agent: ${found.length} source(s) in the register for "${r.question.slice(0, 80)}", ${leftOut} left out (use not clearly allowed)`,
  );
  return found;
}

const Topics = z.object({ questions: z.array(z.object({ question: z.string(), why: z.string() })) });
const SCOUT_QUESTIONS = 6;

/**
 * A scout job (ADR 0231): what a course on the topic needs sources for, and for each the source
 * agent's search, before any course asks. The questions are linked to the sources found, so a later
 * question like one of them reads those sources first.
 */
export async function scoutTopic(t: ResearchTools, job: JobRow): Promise<null> {
  const [topic] = await t.sql<
    {
      catalogKey: string;
      title: string;
      description: string;
      language: string;
      plan: { goal?: string; structure?: { modules?: { title: string; goal: string }[] } } | null;
    }[]
  >`
    select kit_topic_key(tenant_id, key) as catalog_key, title, description, language, plan from kit_topics where id = ${job.topicId}
  `;
  if (!topic) return null;
  const modules = await t.sql<
    { title: string; teaches: string }[]
  >`select title, teaches from kit_catalog where topic_key = ${topic.catalogKey} order by updated_at desc limit 30`;
  const outline = [
    ...(topic.plan?.structure?.modules ?? []).map((m) => `- ${m.title}: ${m.goal}`),
    ...modules.map((m) => `- ${m.title}: ${m.teaches.replace(/\n/g, "; ")}`),
  ].join("\n");
  const out = await t.ask(job, "research", null, {
    system: `You prepare the sources for a training course before it is written. Name what the course needs reliable, current sources for: the official documentation of its tools and versions, standards, laws and regulations, security advisories, release notes. At most ${SCOUT_QUESTIONS} precise questions, each with why the course needs it.`,
    prompt: `Topic: ${topic.title}\n${topic.description}${topic.plan?.goal ? `\nGoal: ${topic.plan.goal}` : ""}${outline ? `\nModules:\n${outline}` : ""}\nToday is ${await jobDay(t.sql, job)}.`,
    schema: Topics,
  });
  let found = 0;
  for (const q of out.value.questions.slice(0, SCOUT_QUESTIONS)) {
    const urls = await scoutSources(t, job, "scout", q, topic.language);
    found += urls.length;
    if (urls.length)
      await rememberSources(
        t.sql,
        job.topicId,
        "scout",
        q.question,
        urls.map((url) => ({ url, title: null, trust: "unknown", quote: "" })),
      );
  }
  await t.sql`update kit_topics set scouted_at = now() where id = ${job.topicId}`;
  await t.note(job, "scout", `scouted ${out.value.questions.length} question(s): ${found} source(s) in the register`);
  return null;
}

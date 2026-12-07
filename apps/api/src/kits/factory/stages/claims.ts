/** Proving a block's claims: their pages, the research agent, or a consensus of providers (ADR 0420). */
import type { KitCheckResult, KitVersionView } from "@academy/contracts";
import { frame } from "../../../ai/material.js";
import { failureText, ResourcesExhaustedError } from "../../../ai/provider.js";
import { HttpError } from "../../../errors.js";
import { AtCap, Halted } from "../../cap.js";
import { readConsensus } from "../../consensus-setting.js";
import { jobDay } from "../../job-day.js";
import { claimUnit } from "../../repair-rounds.js";
import { research } from "../../research.js";
import { recordKitCheck } from "../../store.js";
import { ClaimVerdicts, Consensus, SearchCheck } from "../../writer-body.js";
import type { FactoryHost } from "../host.js";
import type { JobRow, Stage } from "../types.js";
import { context } from "./common.js";
import { onTo, repairOr, version } from "./flow.js";
import { knownOnly, readSources } from "./sources.js";

type Claim = KitVersionView["body"]["claims"][number];

/** The claims whose page the job read, checked against it by the author's provider's peer. */
async function pageVerdicts(f: FactoryHost, job: JobRow, claims: Claim[], author: string | null) {
  const verdicts = new Map<string, { verdict: string; quote: string }>();
  const sourced = claims.filter((c) => c.sourceUrl && job.state.sources?.[c.sourceUrl]);
  if (sourced.length) {
    const pages = [...new Set(sourced.map((c) => c.sourceUrl!))]
      .map((url) => frame("source", { url }, job.state.sources![url]!.text))
      .join("\n\n");
    const out = await f.ask(job, "claims", author, {
      system:
        "You check sentences of a teaching block against the page each one names. supported: the page says it (quote the words). contradicted: the page says otherwise (quote it). not_found: the page doesn't say it. Judge by the page only, not by what you know.",
      prompt: `Sentences:\n${sourced.map((c) => `${c.key} [${c.sourceUrl}]: ${c.sentence}`).join("\n")}\n\nPages:\n${pages}`,
      schema: ClaimVerdicts,
    });
    for (const r of out.value.verdicts) verdicts.set(r.key, r);
  }
  return verdicts;
}

/**
 * Proves each claim: against the page it names; where it names none, or its page can't be read or
 * doesn't say it, the research agent looks for a source; where none can be used (no source, or
 * one its licence keeps out), two providers other than the author's must agree. A claim about the
 * law always needs a source.
 */
export async function claims(f: FactoryHost, job: JobRow): Promise<Stage | null> {
  const ctx = await context(f, job);
  const v = await version(f, job);
  const claims = v.body.claims;
  if (claims.length === 0) return onTo(f, job, "security");
  const author = v.author?.provider ?? null;
  await readSources(
    f,
    job,
    await knownOnly(f, job, [...new Set(claims.flatMap((c) => (c.sourceUrl ? [c.sourceUrl] : [])))]),
    ctx.topic.language,
  );
  const verdicts = await pageVerdicts(f, job, claims, author);
  const results: KitCheckResult[] = [];
  // Claims shown wrong go to a repair; ones nothing could prove stay open for a person (ADR 0414): a repair can't find a source either.
  const wrong = new Set<string>();
  for (const c of claims) {
    const r = verdicts.get(c.key);
    if (r?.verdict === "supported") {
      // The page's words stay in the run: the check keeps the address (ADR 0244).
      results.push({ key: c.key, passed: true, note: `source ${c.sourceUrl}`, basis: "source", url: c.sourceUrl });
      continue;
    }
    if (r?.verdict === "contradicted") {
      results.push({ key: c.key, passed: false, note: `contradicted by ${c.sourceUrl}` });
      wrong.add(c.key);
      continue;
    }
    // No usable source named: the research agent looks for one.
    const [found] = await research(
      f.tools,
      job,
      "claims",
      [
        {
          question: `Is this statement correct, and which official source says so? "${c.sentence}"`,
          why: `a ${c.kind} claim of the block "${ctx.block.title}" must be proven`,
        },
      ],
      ctx.topic.language,
    );
    if (found?.answer && found.sources.length) {
      results.push({
        key: c.key,
        passed: true,
        note: `source found by research: ${found.sources[0]!.url} — ${found.answer.slice(0, 200)}`,
        basis: "source",
        url: found.sources[0]!.url,
      });
      continue;
    }
    if (c.kind === "law") {
      results.push({
        key: c.key,
        passed: false,
        note: "open: a statement about the law needs a source; none was found",
      });
      continue;
    }
    const { wrong: differs, ...agreed } = await consensus(f, job, c.sentence, author, ctx.topic.language);
    results.push({ ...agreed, key: c.key, ...(agreed.passed ? { basis: "model" as const } : {}) });
    if (differs) wrong.add(c.key);
  }
  const failed = results.filter((r) => !r.passed);
  const open = failed.length - wrong.size;
  await recordKitCheck(f.deps.sql, v.id, "claims", {
    by: null,
    passed: failed.length === 0,
    notes: `${results.length - failed.length} of ${results.length} proven${wrong.size ? `, ${wrong.size} shown wrong` : ""}${open ? `, ${open} open (no usable source: for a person to judge)` : ""}`,
    results,
  });
  await f.note(
    job,
    "claims",
    `${results.length - failed.length} of ${results.length} claims proven${wrong.size ? `, ${wrong.size} wrong` : ""}${open ? `, ${open} open` : ""}`,
  );
  job.state.output = { results };
  return repairOr(
    f,
    job,
    "claims",
    claims
      .filter((c) => wrong.has(c.key))
      .map((c) => ({
        unit: claimUnit(c),
        text: `claim ${c.key} (${c.sentence}): ${failed.find((f) => f.key === c.key)?.note ?? "wrong"}`,
      })),
    "security",
  );
}

/**
 * Why a voter gave no verdict, for the statement's note: too few voters set, or a failure that
 * leaves the statement open. A stop, a cost limit or no credit stays what it is.
 */
function voterFailure(err: unknown, asked: number, wanted: number): string {
  if (err instanceof HttpError && err.code === "kit_no_independent_provider")
    return `only ${asked} of ${wanted} voters set (Admin console → AI → AI providers → Tasks: “Course studio: third review (third provider)”)`;
  // A stop, a cost limit or no credit stays what it is; any other failure leaves this statement open.
  if (err instanceof AtCap || err instanceof Halted || err instanceof ResourcesExhaustedError) throw err;
  return `a voter failed: ${failureText(err).slice(0, 160)}`;
}

/**
 * A statement without a usable source (ADR 0420): the providers set for "third review", other than
 * the author's, judge it blind, one after the other, as many as the setting says; it counts when
 * enough of them agree and, with the search on, a short web search doesn't contradict them. A
 * voter that fails hands over to the next one set (the routed call), and one that can't be reached
 * leaves the statement open; nothing outside the set-up is asked. The search's hits only check the
 * models: they are never the statement's source and are not kept. `wrong`: a voter or the search
 * says it is wrong, which a repair can mend (ADR 0414).
 */
export async function consensus(
  f: FactoryHost,
  job: JobRow,
  sentence: string,
  author: string | null,
  language: string,
): Promise<{ key: string; passed: boolean; note?: string; wrong: boolean }> {
  const setting = await (f.deps.consensus?.() ?? readConsensus(f.deps.sql));
  const voters: string[] = [];
  const notes: string[] = [];
  let agree = 0;
  let wrong = false;
  for (let i = 0; i < setting.voters && !wrong; i++) {
    // Not enough voters left to reach the quorum: stop asking.
    if (agree + (setting.voters - i) < setting.agree) break;
    let out;
    try {
      out = await f.ask(job, "consensus", [...(author ? [author] : []), ...voters], {
        system:
          "You judge on your own whether a statement in a course is correct today, as an expert of the field. agrees: correct as stated. differs: wrong or misleading (say what is right). unsure: you can't tell reliably. Don't agree out of politeness.",
        prompt: `Statement: ${sentence}\nToday is ${await jobDay(f.deps.sql, job)}.`,
        schema: Consensus,
        effort: "low",
      });
    } catch (err) {
      notes.push(voterFailure(err, voters.length, setting.voters));
      break;
    }
    voters.push(out.provider);
    notes.push(
      `${out.provider}: ${out.value.verdict}${out.value.verdict === "agrees" ? "" : ` (${out.value.note.slice(0, 200)})`}`,
    );
    if (out.value.verdict === "agrees") agree++;
    else if (out.value.verdict === "differs") wrong = true;
  }
  let passed = !wrong && agree >= setting.agree;
  if (passed && setting.search) ({ passed, wrong } = await searched(f, job, { sentence, language, author }, notes));
  const tally = `${agree} of ${setting.voters} agree, ${setting.agree} needed`;
  return {
    key: "",
    passed,
    note: `${passed || wrong ? "" : "open: "}no usable source; consensus (${tally}): ${notes.join("; ")}`.slice(0, 600),
    wrong,
  };
}

/** With the search on, the web search may still leave the statement open or show it wrong (ADR 0420). */
async function searched(
  f: FactoryHost,
  job: JobRow,
  claim: { sentence: string; language: string; author: string | null },
  notes: string[],
): Promise<{ passed: boolean; wrong: boolean }> {
  const checked = await searchVote(f, job, claim.sentence, claim.language, claim.author);
  notes.push(`web search: ${checked.note}`);
  if (checked.verdict === "contradicts") return { passed: false, wrong: true };
  if (checked.verdict === "none") return { passed: false, wrong: false };
  return { passed: true, wrong: false };
}

/**
 * The web search as the consensus's last check (ADR 0420): the platform's search, its hits' titles
 * and snippets read by a provider other than the author's (from "third review"), never a page
 * fetched and nothing kept. "none" when the search can't run: then the statement stays open, as
 * the setting asks for it.
 */
export async function searchVote(
  f: FactoryHost,
  job: JobRow,
  sentence: string,
  language: string,
  author: string | null,
): Promise<{ verdict: "supports" | "contradicts" | "unclear" | "none"; note: string }> {
  const search = f.deps.search;
  if (!search) return { verdict: "none", note: "no search account set up (Admin console → Courses → Web search)" };
  let hits: { url: string; title: string; snippet?: string }[];
  try {
    const found = await search(sentence.slice(0, 300), language);
    await f.spend(job, found.costEur);
    hits = found.hits.slice(0, 8);
  } catch (err) {
    return { verdict: "none", note: `the search failed: ${failureText(err).slice(0, 120)}` };
  }
  if (!hits.length) return { verdict: "unclear", note: "nothing found" };
  let out;
  try {
    out = await f.ask(job, "search_check", author, {
      system:
        "You check a statement against what a web search found: the hits' titles and short snippets only. supports: the hits say the same. contradicts: the hits say otherwise. unclear: they don't say. Judge by the hits only.",
      prompt: `Statement: ${sentence}\n\nHits:\n${hits.map((h, i) => `${i + 1}. ${h.title}\n${h.snippet ?? ""}`).join("\n\n")}`,
      schema: SearchCheck,
    });
  } catch (err) {
    if (err instanceof AtCap || err instanceof Halted || err instanceof ResourcesExhaustedError) throw err;
    return { verdict: "none", note: `reading the hits failed: ${failureText(err).slice(0, 120)}` };
  }
  return { verdict: out.value.verdict, note: `${out.value.verdict} (${out.provider}, ${hits.length} hit(s))` };
}

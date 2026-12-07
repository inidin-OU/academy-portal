/** The units check (ADR 0505) and the copy check (ADR 0244). */
import { loadChecklist, saveChecklist } from "../../checklist-store.js";
import { copiedFrom, copyNote } from "../../originality.js";
import { pathRules } from "../../paths.js";
import { copyUnit } from "../../repair-rounds.js";
import { recordKitCheck } from "../../store.js";
import { compareUnits, derivedChecklist } from "../../units.js";
import type { FactoryHost } from "../host.js";
import type { JobRow, Stage } from "../types.js";
import { context } from "./common.js";
import { repairOr, version } from "./flow.js";
import { knownOnly, readSources } from "./sources.js";

/**
 * The units check (ADR 0505): the block against its check list, after writing and after every
 * repair. A missing unit goes to a repair; a media unit is for a person. A block written before
 * gets its check list taken from what it has.
 */
export async function units(f: FactoryHost, job: JobRow): Promise<Stage | null> {
  const v = await version(f, job);
  let list = await loadChecklist(f.deps.sql, v.id);
  if (!list) {
    list = derivedChecklist(v.body);
    await saveChecklist(f.deps.sql, v.id, list);
    await f.note(job, "units", "no check list yet: taken from the block as it is");
  }
  const found = compareUnits(v.body, list);
  await recordKitCheck(f.deps.sql, v.id, "units", {
    by: null,
    passed: found.passed,
    notes: [
      `${list.units.length - found.findings.length - found.media.length} of ${list.units.length} unit(s) delivered.`,
      found.findings.length ? `${found.findings.length} missing.` : "",
      found.media.length ? `For a person: ${found.media.join("; ")}.` : "",
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 2000),
    results: found.results,
  });
  await f.note(
    job,
    "units",
    found.passed
      ? `every unit of the check list delivered${found.media.length ? `; ${found.media.length} media unit(s) for a person` : ""}`
      : `${found.findings.length} unit(s) missing`,
  );
  job.state.output = { passed: found.passed, results: found.results };
  return repairOr(f, job, "units", found.findings, "originality");
}

/**
 * The copy check (ADR 0244): the block against the pages this job read and the ones it names, all
 * from the register. Runs of the same words, the same lines of code or a page's outline go to a
 * repair; the check keeps where they were and from which page, never the words.
 */
export async function originality(f: FactoryHost, job: JobRow): Promise<Stage | null> {
  const ctx = await context(f, job);
  const v = await version(f, job);
  // An organisation's own course may quote its material (ADR 0245): nothing to check.
  if (!pathRules(job.workPath).ownWords) {
    await recordKitCheck(f.deps.sql, v.id, "originality", {
      by: null,
      passed: true,
      notes: "an organisation's internal course: quoting its material is allowed",
      results: [],
    });
    return "run";
  }
  const named = [
    ...v.body.sources.map((s) => s.url),
    ...v.body.claims.flatMap((c) => (c.sourceUrl ? [c.sourceUrl] : [])),
  ];
  await readSources(f, job, await knownOnly(f, job, [...new Set(named)]), ctx.topic.language);
  // The organisation's own material may be quoted in its public course too (ADR 0402): it isn't compared.
  const own = new Set(job.state.own ?? []);
  const pages = Object.entries(job.state.sources ?? {}).flatMap(([url, p]) =>
    p && !own.has(url) ? [{ url, text: p.text }] : [],
  );
  const b = v.body;
  const parts = [
    { part: "explanation", text: b.explanation },
    ...b.exercises.map((x) => ({ part: `exercise:${x.key}`, text: x.task })),
    { part: "mistakes", text: b.mistakes.map((m) => `${m.title}\n${m.symptom}\n${m.fix}`).join("\n") },
    { part: "questions", text: b.questions.map((q) => `${q.prompt}\n${q.options.join("\n")}\n${q.why}`).join("\n") },
    { part: "flashcards", text: b.flashcards.map((f) => `${f.front}\n${f.back}`).join("\n") },
    ...(b.script ? [{ part: "script", text: b.script.text }] : []),
  ];
  const code = [
    ...b.examples.map((e) => ({ part: `example:${e.key}`, text: Object.values(e.files).join("\n") })),
    ...b.exercises.map((x) => ({
      part: `exercise:${x.key}`,
      text: [...Object.values(x.starter), ...Object.values(x.solution)].join("\n"),
    })),
  ];
  const found = copiedFrom(parts, code, pages);
  const notes = found.map(copyNote);
  const findings = found.map((f, i) => ({ unit: copyUnit(f.part), text: notes[i]! }));
  await recordKitCheck(f.deps.sql, v.id, "originality", {
    by: null,
    passed: found.length === 0,
    notes: pages.length
      ? `${found.length} finding(s) against ${pages.length} page(s)`
      : "no pages were read: nothing to compare with",
    results: found.map((f, i) => ({ key: `${f.part}:${i + 1}`, passed: false, note: notes[i]!.slice(0, 600) })),
  });
  await f.note(
    job,
    "originality",
    found.length
      ? `${found.length} part(s) too close to a source`
      : `own words: nothing taken over from ${pages.length} page(s)`,
  );
  job.state.output = { passed: found.length === 0, findings: notes };
  return repairOr(f, job, "originality", findings, "run");
}

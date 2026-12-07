/** The review per unit by another provider and the second opinion after three rounds (ADR 0505). */
import type { KitAuthor, KitChecklist, KitVersionView } from "@academy/contracts";
import { HttpError } from "../../../errors.js";
import { loadChecklist, saveChecklist } from "../../checklist-store.js";
import { languageReviewSystem, teachesLanguage } from "../../language.js";
import {
  dueOpinions,
  SECOND_OPINION_SYSTEM,
  SecondOpinion,
  secondOpinionPrompt,
  withOpinions,
} from "../../repair-rounds.js";
import { recordKitCheck } from "../../store.js";
import {
  dueUnits,
  findingOf,
  fingerprints,
  latestUnitResults,
  REVIEW_UNITS,
  reviewPrompt,
  roundResults,
  saveUnitResults,
  unitContents,
  type UnitResult,
  UnitReview,
  WHOLE,
} from "../../unit-review.js";
import { derivedChecklist } from "../../units.js";
import { REVIEW_BAR } from "../../writer-body.js";
import type { FactoryHost } from "../host.js";
import type { JobRow, Stage } from "../types.js";
import { blockBrief, context } from "./common.js";
import { repairOr, version } from "./flow.js";

/**
 * The review by another provider. The first round reads the whole block. A later round remembers
 * (ADR 0414): it gets its last serious findings and only the parts the repairs changed or the
 * findings are in, checks the findings are fixed and the changes right, thinking less; it reads the
 * whole block again only when it can't place a finding or most of the block changed.
 */
/**
 * The review per unit (ADR 0505 part 3): a reviewer of another provider gives every unit of the
 * check list a result of its own, kept with the unit's fingerprint. A later round reviews only the
 * units that changed or haven't passed, with their earlier finding; a passed unit on the same text
 * keeps its result. Failed units go to a repair with problem, reason, fix and criterion; a unit that
 * can't be checked is for a person and uses no repair.
 */
export async function review(f: FactoryHost, job: JobRow): Promise<Stage | null> {
  const ctx = await context(f, job);
  const v = await version(f, job);
  const author = v.author?.provider ?? null;
  const round = (job.state.reviews ?? 0) + 1;
  let list = await loadChecklist(f.deps.sql, v.id);
  if (!list) await saveChecklist(f.deps.sql, v.id, (list = derivedChecklist(v.body)));
  const contents = unitContents(v.body, list);
  const prints = fingerprints(list, contents);
  // A finding a second opinion found not to hold, on the unit as it is, counts as passed (ADR 0505 part 4).
  const opinions = await latestUnitResults(f.deps.sql, v.id, "second_opinion");
  const latest = withOpinions(await latestUnitResults(f.deps.sql, v.id, "review"), opinions, prints);
  const due = dueUnits(list, prints, latest);
  const asked = [...due.units.map((u) => u.key), ...(due.whole ? [WHOLE] : [])];
  let by: KitAuthor | null = null;
  let notes = "";
  if (asked.length) {
    const out = await f.ask(job, "review", author, {
      system: [
        teachesLanguage(ctx.topic)
          ? languageReviewSystem(ctx.topic, ctx.language)
          : `You review the units of one teaching block of a course on ${ctx.topic.title}${ctx.topic.runtimeVersion ? ` (version ${ctx.topic.runtimeVersion})` : ""}, written in ${ctx.language} by another model, as a subject expert would before it goes to every learner of the topic: correct, complete for its criteria and competencies, at training level, right for a learner with the given prior knowledge.`,
        REVIEW_BAR,
        REVIEW_UNITS,
      ].join("\n\n"),
      prompt: `${blockBrief(ctx)}\n\n${reviewPrompt(list, contents, due, latest)}`,
      schema: UnitReview,
      // A later round checks findings on the units that changed: less thinking than a first reading.
      ...(round > 1 ? { effort: "low" as const } : {}),
    });
    by = { provider: out.provider, model: out.model };
    notes = out.value.notes;
    const rows = roundResults(asked, out.value).map((r) => ({ ...r, fingerprint: prints.get(r.unitKey)!, round }));
    await saveUnitResults(f.deps.sql, v.id, "review", rows, by);
    for (const r of rows) latest.set(r.unitKey, r);
  }
  await secondOpinion(f, job, v, by, { list, contents, prints, latest, opinions, round });
  const units = new Map(list.units.map((u) => [u.key, u]));
  const keys = [...list.units.filter((u) => u.kind !== "media").map((u) => u.key), WHOLE];
  const state = keys.map((k) => ({ key: k, r: latest.get(k) }));
  const failed = state.filter((x) => x.r?.status === "failed");
  const person = state.filter((x) => x.r?.status === "cannot_check");
  const open = state.filter((x) => !x.r || x.r.status === "unchecked");
  const passed = failed.length === 0 && person.length === 0 && open.length === 0;
  await recordKitCheck(f.deps.sql, v.id, "review", {
    by: by ?? v.checks.review?.by ?? null,
    passed,
    notes: [
      `Round ${round}: ${asked.length} unit(s) reviewed, ${keys.length - asked.length} kept from before.`,
      `${keys.length - failed.length - person.length - open.length} passed, ${failed.length} failed, ${person.length} for a person, ${open.length} not reviewed.`,
      notes,
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 2000),
    results: state.map(({ key, r }) => ({
      key,
      passed: r?.status === "passed",
      ...(r && r.status !== "passed"
        ? { note: `${r.status}: ${r.problem}${r.fix ? ` → ${r.fix}` : ""}`.slice(0, 2000) }
        : {}),
    })),
  });
  job.state.reviews = round;
  job.state.changed = [];
  await f.note(
    job,
    "review",
    `${by ? `${by.provider} ${by.model}` : "no model"}: ${asked.length} unit(s) reviewed; ${passed ? "passed" : `${failed.length} failed, ${person.length} for a person, ${open.length} not reviewed`}`,
  );
  job.state.output = {
    passed,
    units: Object.fromEntries(state.map(({ key, r }) => [key, r?.status ?? "unchecked"])),
  };
  return repairOr(
    f,
    job,
    "review",
    failed.map(({ key, r }) => ({ unit: key, text: findingOf(units.get(key), r!) })),
    "claims",
  );
}

/**
 * The decision after three rounds (ADR 0505 part 4): a finding the review kept making on a unit whose
 * rounds are used goes to a second opinion by a provider other than the author's and the reviewer's.
 * One that doesn't hold counts as passed; one that holds is for a person. Without such a provider,
 * every one is for a person.
 */
export async function secondOpinion(
  f: FactoryHost,
  job: JobRow,
  v: KitVersionView,
  by: KitAuthor | null,
  u: {
    list: KitChecklist;
    contents: Map<string, string>;
    prints: Map<string, string>;
    latest: Map<string, UnitResult>;
    opinions: Map<string, UnitResult>;
    round: number;
  },
): Promise<void> {
  const { round } = u;
  const due = dueOpinions(u.latest, u.opinions, u.prints, job.state.unitRepairs ?? {});
  if (!due.length) return;
  const listed = new Map(u.list.units.map((x) => [x.key, x]));
  const units = due.map(
    (key) => listed.get(key) ?? { key, kind: "block", title: "the block as a whole", criteria: u.list.whole },
  );
  // Neither the author's provider nor the reviewer's.
  const avoid = [v.author?.provider, by?.provider ?? v.checks.review?.by?.provider];
  let out;
  try {
    out = await f.ask(
      job,
      "consensus",
      avoid.filter((p): p is string => !!p),
      {
        system: SECOND_OPINION_SYSTEM,
        prompt: secondOpinionPrompt(units, u.latest, u.contents),
        schema: SecondOpinion,
      },
    );
  } catch (err) {
    if (!(err instanceof HttpError && err.code === "kit_no_independent_provider")) throw err;
    await f.note(job, "review", `no provider for a second opinion: ${due.join(", ")} for a person`);
    return;
  }
  const given = new Map(out.value.results.map((r) => [r.unit.trim(), r]));
  const rows: UnitResult[] = due.map((key) => ({
    ...u.latest.get(key)!,
    status: given.get(key)?.verdict === "does_not_hold" ? "passed" : "failed",
    reason: (given.get(key)?.reason ?? "no second opinion given").slice(0, 2000),
    fingerprint: u.prints.get(key)!,
    round,
  }));
  await saveUnitResults(f.deps.sql, v.id, "second_opinion", rows, {
    provider: out.provider,
    model: out.model,
  });
  withOpinions(u.latest, new Map(rows.map((r) => [r.unitKey, r])), u.prints);
  const held = rows.filter((r) => r.status === "failed").length;
  await f.note(
    job,
    "review",
    `second opinion (${out.provider}): ${rows.length - held} finding(s) don't hold, ${held} hold and are for a person`,
  );
}

/** The check list and the writing of a block (ADR 0505). */
import { saveChecklist } from "../../checklist-store.js";
import { createVersion } from "../../store.js";
import { CHECKLIST_TASK, ChecklistOut, checklistText, derivedChecklist, toChecklist } from "../../units.js";
import { sectionsOf, WriterBody } from "../../writer-body.js";
import type { FactoryHost } from "../host.js";
import type { JobRow, Stage } from "../types.js";
import { blockBrief, context, documentationOf, lookUp, stored, writerSystem } from "./common.js";

/**
 * The check list (ADR 0505), made before writing by the writer's model: the units the block will
 * deliver with their tasks, proofs and criteria. An empty one is taken from the block once written.
 */
export async function checklist(f: FactoryHost, job: JobRow): Promise<Stage> {
  const ctx = await context(f, job);
  const documentation = documentationOf(job);
  const out = await f.ask(job, "checklist", null, {
    system: `${writerSystem(ctx)}\n\n${CHECKLIST_TASK}`,
    ...(documentation ? { stable: documentation } : {}),
    prompt: blockBrief(ctx, job.state.notes),
    schema: ChecklistOut,
  });
  if (out.value.units.length) {
    job.state.checklist = toChecklist(out.value, { provider: out.provider, model: out.model });
    const n = job.state.checklist.units.length;
    await f.note(
      job,
      "checklist",
      `${n} unit(s) to deliver: ${job.state.checklist.units.map((u) => u.key).join(", ")}`,
    );
  } else await f.note(job, "checklist", "no units listed: the check list is taken from the block once written");
  job.state.output = { checklist: job.state.checklist ?? null };
  return "write";
}

export async function write(f: FactoryHost, job: JobRow): Promise<Stage> {
  const ctx = await context(f, job);
  const brief = blockBrief(ctx, job.state.notes);
  const found = await lookUp(
    f,
    job,
    "writing a block of the course: its facts, current versions, recent changes and advisories, the exact wording of rules",
    brief,
    ctx.topic.language,
  );
  const documentation = documentationOf(job);
  const out = await f.ask(job, "write", null, {
    system: writerSystem(ctx),
    // The pages first, where the repairs that follow read them from the provider's cache (ADR 0414).
    ...(documentation ? { stable: documentation } : {}),
    prompt: `${brief}${found}${job.state.checklist ? `\n\n${checklistText(job.state.checklist)}` : ""}${documentation ? "" : "\n\nNo pages were given: write from what you know reliably, and name the official pages for the claims."}${job.state.feedback ? `\n\nA person sent the last draft back with: ${job.state.feedback}` : ""}`,
    schema: WriterBody,
  });
  const { body } = await stored(f, job, { stage: "write", ctx, w: out.value, documentation });
  job.versionId = await createVersion(
    f.deps.sql,
    job.topicId,
    job.blockKey!,
    { variant: "base", author: { provider: out.provider, model: out.model }, body },
    null,
  );
  const sections = sectionsOf(body, out.value);
  await saveChecklist(f.deps.sql, job.versionId, {
    ...(job.state.checklist ?? derivedChecklist(body, sections)),
    sections,
  });
  delete job.state.checklist;
  job.state.output = {
    ...(job.state.output as object | undefined),
    versionId: job.versionId,
    examples: body.examples.length,
    exercises: body.exercises.length,
    claims: body.claims.length,
  };
  await f.note(
    job,
    "write",
    `wrote content version (${body.examples.length} examples, ${body.exercises.length} exercises, ${body.claims.length} claims) with ${out.provider} ${out.model}`,
  );
  return "units";
}

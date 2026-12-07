/** The repair of what a check found, within the units it may change (ADR 0505 part 4). */
import { loadChecklist, saveChecklist, textHash } from "../../checklist-store.js";
import { countRounds, limitRepair, limitText, partsChanged, repairLimit } from "../../repair-rounds.js";
import { updateVersion } from "../../store.js";
import { checklistText } from "../../units.js";
import { RepairBody, repaired, repairScope, sectionsOf, toWriter } from "../../writer-body.js";
import type { FactoryHost } from "../host.js";
import type { JobRow, Stage } from "../types.js";
import { blockBrief, context, documentationOf, stored, writerSystem } from "./common.js";
import { version } from "./flow.js";

export async function repair(f: FactoryHost, job: JobRow): Promise<Stage> {
  const fix = job.state.fix;
  if (!fix) return "run";
  const ctx = await context(f, job);
  const v = await version(f, job);
  const documentation = documentationOf(job);
  const list = await loadChecklist(f.deps.sql, v.id);
  const before = toWriter(v.body, list?.sections);
  // What the repair may change (ADR 0505 part 4); a job from before the rounds per unit isn't held to it.
  const limit = fix.units
    ? repairLimit(
        fix.units.map((unit) => ({ unit, text: fix.findings.join(" ") })),
        list,
      )
    : null;
  const out = await f.ask(job, "repair", null, {
    system: `${writerSystem(ctx)}\n\nYou now correct a block a check found faults in. Fix exactly what is listed and keep everything else as it is. Give back only the parts you change, each part whole (a list such as examples or claims as the whole list, with the items you keep); leave out every part you don't change. When an example's output differs, fix the code or the expected output, whichever is wrong. Never weaken a test to make it pass.`,
    // The pages first, as when writing: a repair soon after reads them from the provider's cache (ADR 0414).
    ...(documentation ? { stable: documentation } : {}),
    prompt: `${blockBrief(ctx)}${list ? `\n\n${checklistText(list)}` : ""}\n\nThe ${fix.from} check found:\n${fix.findings.map((f) => `- ${f}`).join("\n")}${limit ? limitText(limit) : repairScope(fix.findings)}\n\nThe block:\n${JSON.stringify(before)}`,
    schema: RepairBody,
  });
  const held = limit
    ? limitRepair(before, repaired(before, out.value), limit)
    : { body: repaired(before, out.value), refused: [] };
  if (held.refused.length)
    await f.note(job, "repair", `refused, outside the findings, kept as it was: ${held.refused.join(", ")}`);
  const from = await textHash(f.deps.sql, v.id);
  const fit = await stored(f, job, { stage: "repair", ctx, w: held.body, documentation });
  await updateVersion(f.deps.sql, v.id, { body: fit.body });
  if (list) await saveChecklist(f.deps.sql, v.id, { ...list, sections: sectionsOf(fit.body, held.body) });
  // What changed: the checks that read none of it are carried over (ADR 0505 part 4).
  const changed = [...new Set([...partsChanged(before, held.body), ...fit.shortened])];
  job.state.changed = [...new Set([...(job.state.changed ?? []), ...changed])];
  job.state.output = { fixed: fix.findings, changed };
  job.state.edits = [...(job.state.edits ?? []), { from, parts: changed }];
  job.state.unitRepairs = countRounds(job.state.unitRepairs ?? {}, fix.units ?? []);
  job.state.repairs = (job.state.repairs ?? 0) + 1;
  delete job.state.fix;
  await f.note(
    job,
    "repair",
    `repair ${job.state.repairs}: fixed ${fix.findings.length} finding(s) of the ${fix.from} check in ${changed.join(", ") || "no part"}${fix.units ? ` (${fix.units.join(", ")})` : ""}; the checks of the changed parts run again`,
  );
  return "units";
}

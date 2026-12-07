/** Running a block's examples and exercises in the code lab. */
import { runUnit } from "../../repair-rounds.js";
import { meets, outputOf } from "../../run-output.js";
import { recordKitCheck } from "../../store.js";
import { runOf } from "../code.js";
import type { FactoryHost } from "../host.js";
import type { JobRow, Stage } from "../types.js";
import { context } from "./common.js";
import { repairOr, version } from "./flow.js";

export async function run(f: FactoryHost, job: JobRow): Promise<Stage | null> {
  const ctx = await context(f, job);
  const v = await version(f, job);
  const language = ctx.topic.labLanguage;
  const { examples, exercises } = v.body;
  if (!language || (examples.length === 0 && exercises.length === 0)) return "review";
  const sandbox = f.deps.sandbox;
  if (!sandbox || !(await sandbox.languages()).includes(language)) {
    await f.note(job, "run", `the code lab can't run ${language} here: the examples stay unchecked`);
    return "review";
  }
  const results: { key: string; passed: boolean; note?: string }[] = [];
  for (const e of examples) {
    const r = await sandbox.execute(runOf(language, e.files, e));
    const failed = meets(r, { expect: { contains: e.expected ? [e.expected] : [], excludes: [] } });
    const { text } = outputOf(r);
    results.push({
      key: `example:${e.key}`,
      passed: !failed,
      ...(failed
        ? { note: `${failed}; output: ${text.slice(0, 300)}${r.stderr ? `; errors: ${r.stderr.slice(0, 300)}` : ""}` }
        : {}),
    });
  }
  for (const x of exercises) {
    // In a code topic an exercise is checked by its tests: without one the repair adds them.
    if (!x.tests.length)
      results.push({
        key: `exercise:${x.key}:tests`,
        passed: false,
        note: "the exercise has no test that checks the solution; add at least one",
      });
    for (const t of x.tests) {
      const r = await sandbox.execute(runOf(language, x.solution, t));
      const failed = meets(r, t);
      results.push({
        key: `exercise:${x.key}:${t.key}`,
        passed: !failed,
        ...(failed
          ? {
              note: `solution: ${failed}; output: ${outputOf(r).text.slice(0, 300)}${r.stderr ? `; errors: ${r.stderr.slice(0, 300)}` : ""}`,
            }
          : {}),
      });
    }
    // A starting point that passes every test already teaches nothing.
    if (Object.keys(x.starter).length && x.tests.length) {
      let all = true;
      for (const t of x.tests) if (meets(await sandbox.execute(runOf(language, x.starter, t)), t)) all = false;
      if (all)
        results.push({
          key: `exercise:${x.key}:starter`,
          passed: false,
          note: "the starting point passes every test already",
        });
    }
  }
  const failed = results.filter((r) => !r.passed);
  await recordKitCheck(f.deps.sql, v.id, "execution", {
    by: null,
    passed: failed.length === 0,
    notes: `${results.length - failed.length} of ${results.length} passed`,
    results,
  });
  await f.note(job, "run", `${results.length - failed.length} of ${results.length} runs passed`);
  job.state.output = { results };
  return repairOr(
    f,
    job,
    "run",
    failed.map((f) => ({ unit: runUnit(f.key), text: `${f.key}: ${f.note ?? "failed"}` })),
    "review",
  );
}

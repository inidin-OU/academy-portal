/** The security check of a block's code. */
import { loadChecklist } from "../../checklist-store.js";
import { CODE, unitsNamed } from "../../repair-rounds.js";
import { recordKitCheck } from "../../store.js";
import { SecurityFindings } from "../../writer-body.js";
import { staticFindings } from "../code.js";
import type { FactoryHost } from "../host.js";
import type { JobRow, Stage } from "../types.js";
import { context } from "./common.js";
import { repairOr, version } from "./flow.js";

export async function security(f: FactoryHost, job: JobRow): Promise<Stage | null> {
  const ctx = await context(f, job);
  const v = await version(f, job);
  const hasCode = v.body.examples.length > 0 || v.body.exercises.length > 0;
  const securityClaims = v.body.claims.filter((c) => c.kind === "security");
  if (!ctx.topic.labLanguage || (!hasCode && securityClaims.length === 0)) return null;
  const flagged = staticFindings(v.body);
  const out = await f.ask(job, "security", v.author?.provider ?? null, {
    system:
      "You check the code of a teaching block for security mistakes a learner would copy: SQL injection, XSS, unsafe password storage, missing CSRF protection on forms that change data, unsafe file handling, secrets in code, and security statements that are wrong. High severity for anything a learner could carry into real code; low for advice. Running code proves nothing about its safety.",
    prompt: `Security statements of the block:\n${securityClaims.map((c) => `- ${c.sentence}`).join("\n") || "(none)"}\n\nCode:\n${[
      ...v.body.examples.map((e) => ({ where: `example ${e.key}`, files: e.files })),
      ...v.body.exercises.map((e) => ({ where: `exercise ${e.key} solution`, files: e.solution })),
    ]
      .flatMap((p) => Object.entries(p.files).map(([name, text]) => `--- ${p.where}: ${name}\n${text}`))
      .join("\n")}`,
    schema: SecurityFindings,
  });
  const high = out.value.findings.filter((f) => f.severity === "high");
  const results = [
    ...flagged.map((f, i) => ({ key: `rule-${i + 1}`, passed: false, note: f })),
    ...out.value.findings.map((f, i) => ({
      key: `finding-${i + 1}`,
      passed: f.severity !== "high",
      note: `${f.where}: ${f.problem}`.slice(0, 600),
    })),
  ];
  const passed = flagged.length === 0 && high.length === 0;
  await recordKitCheck(f.deps.sql, v.id, "security", {
    by: { provider: out.provider, model: out.model },
    passed,
    notes: `${flagged.length} by the rules, ${high.length} serious by ${out.provider}`,
    results,
  });
  await f.note(
    job,
    "security",
    passed ? "no security mistakes found" : `${flagged.length + high.length} security finding(s)`,
  );
  job.state.output = { passed, results };
  const list = await loadChecklist(f.deps.sql, v.id);
  const found = [...flagged, ...high.map((f) => `${f.where}: ${f.problem}`)];
  return repairOr(
    f,
    job,
    "security",
    found.map((text) => ({ unit: unitsNamed(text, list)[0] ?? CODE, text })),
    null,
  );
}

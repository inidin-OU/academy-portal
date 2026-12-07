import type { KitTest } from "@academy/contracts";
import type { SandboxResult } from "../labs/sandbox.js";

/** Comparing what a run of a block's code gave with what its tests expect (moved out of factory.ts). */

const normalise = (s: string) =>
  s
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .trim();

/** What a run gave: the last page's body (and status) for page requests, else the program's output. */
export const outputOf = (r: SandboxResult) => {
  const last = r.http?.at(-1);
  return last ? { text: last.body, status: last.status } : { text: r.stdout, status: null };
};

/** Whether a run meets a test: every text in, none of the excluded, and the status when asked. */
export function meets(r: SandboxResult, t: Pick<KitTest, "expect">): string | null {
  if (r.timedOut) return "timed out";
  const { text, status } = outputOf(r);
  const missing = t.expect.contains.find((c) => !normalise(text).includes(normalise(c)));
  if (missing !== undefined) return `missing "${missing.slice(0, 80)}"`;
  const unwanted = t.expect.excludes.find((c) => normalise(text).includes(normalise(c)));
  if (unwanted !== undefined) return `contains "${unwanted.slice(0, 80)}"`;
  if (t.expect.status !== undefined && status !== t.expect.status)
    return `status ${status ?? "none"}, not ${t.expect.status}`;
  if (!r.http?.length && r.exitCode !== 0) return `exit code ${r.exitCode}: ${r.stderr.slice(0, 200)}`;
  return null;
}

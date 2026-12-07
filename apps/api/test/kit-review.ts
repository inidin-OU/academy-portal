/**
 * The reviewer's answers in the factory's tests (ADR 0505 part 3): a result per unit the round asks
 * for, by the keys of the prompt's "To review" part.
 */
export const unitsAsked = (prompt: string): string[] =>
  [...(prompt.split("\nFor context")[0] ?? "").matchAll(/^### \S+ (\S+?):/gm)].map((m) => m[1]!);

type Status = "passed" | "failed" | "cannot_check";
interface Verdict {
  status: Status;
  problem?: string;
  fix?: string;
  criterion?: string;
}

/** Every unit asked for passes, except those given a verdict here. */
export const review =
  (verdicts: Record<string, Verdict> = {}, notes = "ok") =>
  (prompt: string) => ({
    results: unitsAsked(prompt).map((unit) => ({
      unit,
      status: verdicts[unit]?.status ?? "passed",
      problem: verdicts[unit]?.problem ?? "",
      reason: verdicts[unit] ? "Lernende würden es falsch lernen." : "",
      fix: verdicts[unit]?.fix ?? "",
      criterion: verdicts[unit]?.criterion ?? "",
    })),
    notes,
  });

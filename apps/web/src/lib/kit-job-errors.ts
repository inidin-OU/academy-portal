/** What the AI set-up lacks, by the factory's error code: the AI off, no second provider for a check (ADR 0181), no provider. */
const CONFIG_ERRORS = [
  ["platform_ai_off", "aiOff"],
  ["org_ai_off", "aiOff"],
  ["kit_no_independent_provider", "noChecker"],
  ["kit_task_unconfigured", "noModel"],
] as const;

/** Which plain-words text a factory job's error gets (kits.jobs.errors), or null: the technical message as it is. */
export function jobErrorKind(error: string) {
  if (error.startsWith("ai_resources:")) return "credit";
  if (/cut off/.test(error)) return "cutOff";
  if (/not valid JSON|did not match the schema/.test(error)) return "invalid";
  return CONFIG_ERRORS.find(([code]) => error.startsWith(code))?.[1] ?? null;
}

/** Why a deletion at a provider failed, as the API stores it: a code, the provider's own text after ": " (ADR 0315). */
export const DELETION_ERRORS = ["not_connected", "key_refused", "not_deletable", "provider_refused"] as const;
export type DeletionErrorCode = (typeof DELETION_ERRORS)[number];

/** Entries from before the codes, in English. */
const OLDER: [RegExp, DeletionErrorCode][] = [
  [/is no longer connected/, "not_connected"],
  [/no longer accepts the saved key/, "key_refused"],
  [/can't delete a /, "not_deletable"],
];

/** The code and the provider's text; no code for anything else (an outage the worker tried again), which is all detail. */
export function parseDeletionError(raw: string): { code: DeletionErrorCode | null; detail: string } {
  const at = raw.indexOf(": ");
  const head = at < 0 ? raw : raw.slice(0, at);
  if ((DELETION_ERRORS as readonly string[]).includes(head))
    return { code: head as DeletionErrorCode, detail: at < 0 ? "" : raw.slice(at + 2) };
  const older = OLDER.find(([re]) => re.test(raw));
  return older ? { code: older[1], detail: "" } : { code: null, detail: raw };
}

import { terminationContracts, type TerminationContract } from "@academy/contracts";

/** How long a reference filled in from the link may be: an order's id or a short readable name. */
export const REFERENCE_PREFILL_MAX = 120;

/**
 * The reference the withdrawal button at a purchase fills into the form at /cancel: only a short plain
 * string, without control characters. It is a convenience: the person sees and may change it, and the
 * server only takes it as the person's words about which of their own contracts they mean.
 */
export function prefillReference(raw: string | null | undefined): string {
  if (!raw) return "";
  const plain = raw
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return [...plain].slice(0, REFERENCE_PREFILL_MAX).join("").trim();
}

/** The link of the withdrawal button at a purchase (ADR 0281): the signed-in form with the contract and its reference. */
export function withdrawHereHref(contract: TerminationContract, reference?: string): string {
  const q = new URLSearchParams({ type: "withdrawal", contract });
  const r = prefillReference(reference);
  if (r) q.set("reference", r);
  return `/cancel?${q.toString()}`;
}

/** The contract named in the form's link, if it is one of the known ones. */
export const contractFromQuery = (raw: string | null): TerminationContract | null =>
  raw && (terminationContracts as readonly string[]).includes(raw) ? (raw as TerminationContract) : null;

/** Whether a date the server gave lies ahead, so the button shows. */
export const stillWithdrawable = (until: string | null | undefined, now = Date.now()): until is string =>
  !!until && new Date(until).getTime() > now;

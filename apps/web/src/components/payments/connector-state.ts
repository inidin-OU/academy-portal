/**
 * Small shared rules of the marketplace connector panels (Adyen, Mangopay, Viva …): the state badge's tone and
 * whether missing seller data blocks opening the account.
 */

/** The state badge's tone: green when ready, amber while connected but not ready, slate when not connected. */
export function stateTone(ready: boolean, connected: boolean): "green" | "amber" | "slate" {
  if (ready) return "green";
  return connected ? "amber" : "slate";
}

/** Seller data is missing and no account is open yet: opening one has to wait for the data. */
export function sellerBlocked(v: { connected: boolean; sellerMissing: readonly string[] }): boolean {
  return !v.connected && v.sellerMissing.length > 0;
}

/**
 * The session in an httpOnly cookie (ADR 0371). The web app never holds the session token: a
 * sign-in answer sets it as a cookie on the API host and hands back a handle, `cs.<slot>`, which
 * the app sends where it sent the token before (`Authorization: Bearer cs.3`). The browser adds
 * the cookie, so every call to the API goes with `credentials: "include"`.
 *
 * Every call also names the slot a new session would take (`x-academy-slot`): the lowest one no
 * account signed in on this device uses (ADR 0023: several side by side).
 */
export const SLOT_HEADER = "x-academy-slot";
const SLOTS = 10;

export const isSessionHandle = (token: string | null | undefined): boolean => /^cs\.[0-9]$/.test(token ?? "");
export const slotOfHandle = (token: string | null | undefined): number | null =>
  isSessionHandle(token) ? Number(token!.slice(3)) : null;

let used: number[] = [];
/** The slots the device's signed-in accounts hold (set by the sign-in, lib/auth.tsx). */
export function setUsedSlots(slots: number[]): void {
  used = slots;
}
/** The slot a new session would take. */
export function freeSlot(): number {
  for (let s = 0; s < SLOTS; s++) if (!used.includes(s)) return s;
  return SLOTS - 1;
}

/** The header that reports the device's time zone; the API keeps it as the person's detected zone (ADR 0535). */
export const ZONE_HEADER = "x-time-zone";

/** The browser's time zone (an IANA name), or null where it can't say. */
export function deviceZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/**
 * Headers for a call with this session: the bearer (a handle or, for a moment after an LMS launch, a token), the
 * free slot and the device's time zone.
 */
export function sessionHeaders(token: string | null | undefined): Record<string, string> {
  const zone = deviceZone();
  return {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    [SLOT_HEADER]: String(freeSlot()),
    ...(zone ? { [ZONE_HEADER]: zone } : {}),
  };
}

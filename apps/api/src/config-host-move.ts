import { addMonths, startOfLocalDay } from "./time/calendar.js";
import { platformTimeZone } from "./time/platform-zone.js";

/** The settings of the passkeys and of a move to new host names (ADR 0501), as config.ts has parsed them. */
interface HostMoveSettings {
  PUBLIC_API_URL: string;
  LEGACY_API_URL?: string | undefined;
  HOSTS_MOVED_AT?: string | undefined;
  PLATFORM_TIME_ZONE?: string | undefined;
  PASSKEY_RP_ID?: string | undefined;
  PASSKEY_ORIGINS?: string | undefined;
  PASSKEY_LEGACY_RP_ID?: string | undefined;
}

/** How long a company sign-in keeps its old addresses after the move without its administrator's confirmation. */
export const MOVE_TRANSITION_MONTHS = 3;

/** A move of this installation to new host names: the API's old address, the day, and the end of the transition. */
export interface HostMove {
  legacyApiUrl: string;
  movedAt: Date;
  transitionEnds: Date;
}

const trimmed = (url: string) => url.replace(/\/+$/, "");

export function hostMoveOf(parsed: HostMoveSettings): HostMove | null {
  if (!parsed.LEGACY_API_URL && !parsed.HOSTS_MOVED_AT) return null;
  if (!parsed.LEGACY_API_URL || !parsed.HOSTS_MOVED_AT)
    throw new Error("LEGACY_API_URL and HOSTS_MOVED_AT go together (ADR 0501)");
  const legacyApiUrl = trimmed(parsed.LEGACY_API_URL);
  if (new URL(legacyApiUrl).origin === new URL(parsed.PUBLIC_API_URL).origin)
    throw new Error("LEGACY_API_URL is the API's old address: it must differ from PUBLIC_API_URL");
  // The move is the platform's own: its day starts at midnight in the platform zone (ADR 0535, stage 1).
  const zone = platformTimeZone({ PLATFORM_TIME_ZONE: parsed.PLATFORM_TIME_ZONE });
  const movedAt = startOfLocalDay(zone, parsed.HOSTS_MOVED_AT);
  const transitionEnds = startOfLocalDay(zone, addMonths(parsed.HOSTS_MOVED_AT, MOVE_TRANSITION_MONTHS));
  return { legacyApiUrl, movedAt, transitionEnds };
}

export function passkeysOf(parsed: HostMoveSettings) {
  return {
    rpId: parsed.PASSKEY_RP_ID,
    origins: parsed.PASSKEY_ORIGINS?.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    legacyRpId: parsed.PASSKEY_LEGACY_RP_ID,
  };
}

/**
 * Whether something set up before the move (a company sign-in, an LMS registration) still gives the
 * other side the API's old address: until the transition ends, three months after the move.
 */
export function beforeMove(move: HostMove | null, createdAt: Date, now = new Date()): move is HostMove {
  return !!move && createdAt < move.movedAt && now < move.transitionEnds;
}

/**
 * An address on the API for something set up at `createdAt`: the old one while `beforeMove` holds (the
 * other side registered it so), else the current one. Without a date: the current one.
 */
export function apiAddress(config: { cell: { apiUrl: string }; hostMove: HostMove | null }, path: string) {
  return (createdAt?: Date) =>
    createdAt && beforeMove(config.hostMove, createdAt)
      ? `${config.hostMove!.legacyApiUrl}${path}`
      : `${trimmed(config.cell.apiUrl)}${path}`;
}

/**
 * The addresses of a path on the API that count as this API's own: the current one and, after a move,
 * the old one (the old host passes requests on to this API, ADR 0501). For checks of a signed address
 * such as a DPoP proof's `htu`; never for building links.
 */
export function ownApiUrls(config: { cell: { apiUrl: string }; hostMove: HostMove | null }, path: string): string[] {
  const urls = [`${trimmed(config.cell.apiUrl)}${path}`];
  if (config.hostMove) urls.push(`${config.hostMove.legacyApiUrl}${path}`);
  return urls;
}

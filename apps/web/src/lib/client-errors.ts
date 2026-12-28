/**
 * Browser errors as reports for the console's events store (central logging, the portal's ADR 0669): the pages'
 * uncaught errors, rejected promises and error boundaries, masked, throttled and without duplicates, handed to a
 * sender each app sets (the portal posts to its API, the console and the site to their own routes).
 *
 * What goes: the error's message and stack with email addresses, tokens, query strings, ids, long digit runs and user
 * folders masked; the page as its route pattern (`/courses/[courseId]`), never its address; the browser's family,
 * major version and system. Never form values, names, the address's query or anything a person typed.
 *
 * The portal holds this file (apps/web/src/lib/client-errors.ts); the admin console and the site keep byte-exact
 * copies (copies.json there). It imports nothing, so it works the same in all three.
 */

/** One browser error as the routes take it. */
export interface ClientErrorReport {
  /** The error's message, masked (at most 1000 characters). */
  message: string;
  /** Its stack, masked (at most 8000 characters). */
  stack?: string;
  /** The page as its route pattern, without ids (at most 200 characters). */
  page: string;
  /** The browser's family, major version and system, e.g. "Firefox 133 (Windows)". */
  agent?: string;
}

/** Sends one report; its failures are swallowed by the reporter (a report about a failed report would loop). */
export type ReportSender = (report: ClientErrorReport) => Promise<unknown> | void;

/** At most this many reports a minute and per page load; repeats of one kind go once per page load. */
const PER_MINUTE = 5;
const PER_PAGE_LOAD = 30;
const KINDS_KEPT = 100;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const BEARER = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}/gi;
const QUERY = /\?(?=[^\s"'#<>]*=)[^\s"'#<>)]*/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const USER_FOLDER = /([/\\](?:Users|home)[/\\])[^/\\\s:)]+/gi;
/** A run of 32 and more letters and digits with a digit in it: a key, a token or a signature. */
const TOKEN = /\b(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{32,}\b/g;
/** In a message also shorter tokens (20 and more with a digit) and runs of five and more digits. */
const SHORT_TOKEN = /\b(?=[A-Za-z_-]*\d)(?=\d*[A-Za-z])[A-Za-z0-9_-]{20,}\b/g;
const DIGITS = /\d{5,}/g;

/** Cuts a text to `max` characters. */
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** A stack with its secrets, addresses, ids and user folders masked; the frames' places and lines stay. */
export function maskStack(stack: string, max = 8000): string {
  return cut(
    stack
      .replace(JWT, "[token]")
      .replace(BEARER, "$1 [redacted]")
      .replace(QUERY, "?[query]")
      .replace(EMAIL, "[email]")
      .replace(UUID, "[id]")
      .replace(USER_FOLDER, "$1[user]")
      .replace(TOKEN, "[token]"),
    max,
  );
}

/** A message masked like a stack, and its shorter tokens and long digit runs too. */
export function maskMessage(message: string, max = 1000): string {
  return cut(
    maskStack(message, 4 * max)
      .replace(SHORT_TOKEN, "[token]")
      .replace(DIGITS, "#"),
    max,
  );
}

/** A path segment that names one thing (an id, a slug with a number, an address) rather than a page. */
function idLike(segment: string): boolean {
  return (
    !/^[A-Za-z0-9_-]+$/.test(segment) ||
    /^\d+$/.test(segment) ||
    /^[0-9a-f-]{8,}$/i.test(segment) ||
    (segment.length >= 16 && /\d/.test(segment))
  );
}

/** Route parameters as Next's `useParams()` gives them. */
export type PageParams = Readonly<Record<string, string | string[] | undefined>>;

/**
 * The page as its route pattern: a segment that is a route parameter's value becomes `[name]`, any other that looks
 * like an id `[id]`. Without the query and the fragment; at most 200 characters.
 */
export function pagePattern(pathname: string, params: PageParams = {}): string {
  const names = new Map<string, string>();
  for (const [name, value] of Object.entries(params)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) if (v) names.set(v, name);
  }
  const segments = pathname
    .split(/[?#]/)[0]
    ?.split("/")
    .filter(Boolean)
    .map((s) => {
      let plain = s;
      try {
        plain = decodeURIComponent(s);
      } catch {
        // A malformed escape: the segment as it is.
      }
      const name = names.get(plain) ?? names.get(s);
      return name && /^[A-Za-z0-9_-]{1,40}$/.test(name) ? `[${name}]` : idLike(s) ? "[id]" : s;
    });
  return cut(`/${(segments ?? []).join("/")}`, 200).replace(/…$/, "");
}

/** The browser's family, major version and system from its user agent: "Chrome 131 (Android)"; null when unknown. */
export function agentOf(userAgent: string): string | null {
  const family =
    /\b(Edg|OPR|Firefox|SamsungBrowser)\/(\d+)/.exec(userAgent) ??
    /\b(Chrome|CriOS)\/(\d+)/.exec(userAgent) ??
    /\bVersion\/(\d+)[\d.]* (?:Mobile\/\S+ )?Safari\//.exec(userAgent);
  if (!family) return null;
  const names: Record<string, string> = { Edg: "Edge", OPR: "Opera", CriOS: "Chrome", SamsungBrowser: "Samsung" };
  const [name, major] = family.length === 3 ? [names[family[1] ?? ""] ?? family[1], family[2]] : ["Safari", family[1]];
  const system = /Android/.test(userAgent)
    ? "Android"
    : /iPhone|iPad|iPod/.test(userAgent)
      ? "iOS"
      : /Windows/.test(userAgent)
        ? "Windows"
        : /CrOS/.test(userAgent)
          ? "ChromeOS"
          : /Mac OS X/.test(userAgent)
            ? "macOS"
            : /Linux/.test(userAgent)
              ? "Linux"
              : "other";
  return `${name} ${major} (${system})`;
}

/** The message and stack of whatever was thrown or rejected. */
export function errorParts(error: unknown): { message: string; stack: string | null } {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`, stack: error.stack ?? null };
  if (typeof error === "string") return { message: error, stack: null };
  return { message: `a ${error === null ? "null" : typeof error} was thrown`, stack: null };
}

/** Errors that say nothing about our code: a browser's notice, another origin's script, an extension, a cancel. */
export function ignored(message: string, stack: string | null): boolean {
  if (/ResizeObserver loop|^Script error\.?$|AbortError|The user aborted a request/.test(message)) return true;
  const frames = (stack ?? "").split("\n").filter((l) => /:\d+:\d+\)?\s*$/.test(l));
  return frames.length > 0 && frames.every((l) => /(chrome|moz|safari(-web)?)-extension:\/\//.test(l));
}

let sender: ReportSender | null = null;
let sentAt: number[] = [];
let sentThisLoad = 0;
const kinds = new Set<string>();

/** Sets where reports go (each app's own route); without a sender nothing is reported. */
export function configureErrorReports(send: ReportSender | null): void {
  sender = send;
}

/** Forgets the counts and kinds sent so far (tests). */
export function resetErrorReports(): void {
  sentAt = [];
  sentThisLoad = 0;
  kinds.clear();
}

/**
 * Reports one error unless it is ignored, its kind went already on this page load, or the limits are reached; true
 * when it was handed to the sender. Never throws.
 */
export function reportClientError(error: unknown, page: string, now = Date.now()): boolean {
  try {
    const send = sender;
    if (!send) return false;
    const { message, stack } = errorParts(error);
    if (ignored(message, stack)) return false;
    const masked = maskMessage(message);
    const firstFrame = (stack ?? "").split("\n").find((l) => /:\d+:\d+\)?\s*$/.test(l)) ?? "";
    const kind = `${masked.replace(/\d+/g, "#")}\u0000${firstFrame.replace(/:\d+:\d+/, "")}`;
    sentAt = sentAt.filter((t) => now - t < 60_000);
    if (kinds.has(kind) || sentAt.length >= PER_MINUTE || sentThisLoad >= PER_PAGE_LOAD) return false;
    if (kinds.size < KINDS_KEPT) kinds.add(kind);
    sentAt.push(now);
    sentThisLoad += 1;
    const agent = typeof navigator === "undefined" ? null : agentOf(navigator.userAgent);
    const report: ClientErrorReport = {
      message: masked || "an error without a message",
      page,
      ...(stack ? { stack: maskStack(stack) } : {}),
      ...(agent ? { agent } : {}),
    };
    void Promise.resolve()
      .then(() => send(report))
      .catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

/**
 * Listens for the window's uncaught errors and rejected promises and reports them with the page `pageOf` names;
 * returns the function that stops listening.
 */
export function installErrorReports(pageOf: () => string): () => void {
  const onError = (e: ErrorEvent) => reportClientError(e.error ?? e.message, pageOf());
  const onRejection = (e: PromiseRejectionEvent) => reportClientError(e.reason, pageOf());
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}

/** The JSON body of a report for a `fetch`: small enough for `keepalive`, which lets it go while the page closes. */
export function reportRequest(report: ClientErrorReport, headers: Record<string, string> = {}): RequestInit {
  return {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(report),
    keepalive: true,
    cache: "no-store",
  };
}

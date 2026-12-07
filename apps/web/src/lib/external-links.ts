/**
 * Links to other websites in what people and trainers write (ADR 0336): they open in a new tab with
 * no referrer and no opener, so the other site learns neither which page the person came from nor
 * can it reach back into the Academy; before leaving, a short notice names the site. No redirect
 * through our servers and no page proxy: the browser goes to the address itself.
 */

/** Every content link's attributes, internal or not: a new tab, no opener, no referrer. */
export const LINK_ATTRS = { target: "_blank", rel: "noopener noreferrer", referrerPolicy: "no-referrer" } as const;

/** The other site's host when `href` leads away from `here` (an http(s) address of another origin), else null. */
export function externalHost(href: string | undefined | null, here: string): string | null {
  if (!href) return null;
  let url: URL;
  try {
    url = new URL(href, here || undefined);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (here) {
    try {
      if (url.origin === new URL(here).origin) return null;
    } catch {
      // `here` isn't an address: every absolute link is outside.
    }
  }
  return url.hostname;
}

/** The session's choice not to see the notice again (until the browser closes). */
export const LEAVE_NOTICE_KEY = "academy.leaveNotice";

function noticeOff(storage: Pick<Storage, "getItem"> | null): boolean {
  try {
    return storage?.getItem(LEAVE_NOTICE_KEY) === "off";
  } catch {
    return false;
  }
}

export interface LeaveDeps {
  here: string;
  /** Shows the notice for the host; `ok`: go on, `quiet`: no notice again in this session. */
  ask(host: string): Promise<{ ok: boolean; quiet: boolean }>;
  /** Opens the address in a new tab, with no opener and no referrer. */
  open(href: string): void;
  storage: Pick<Storage, "getItem" | "setItem"> | null;
}

/**
 * What a click on a content link does. Inside the Academy: nothing here (the link works as it is).
 * Outside: the notice first (unless switched off for the session), then the new tab. Answers
 * whether it took over the click.
 */
export async function leaveTo(href: string, deps: LeaveDeps): Promise<"inside" | "opened" | "stayed"> {
  const host = externalHost(href, deps.here);
  if (!host) return "inside";
  if (!noticeOff(deps.storage)) {
    const { ok, quiet } = await deps.ask(host);
    if (!ok) return "stayed";
    if (quiet) {
      try {
        deps.storage?.setItem(LEAVE_NOTICE_KEY, "off");
      } catch {
        // No session storage (a private window, blocked site data): the notice comes again next time.
      }
    }
  }
  deps.open(href);
  return "opened";
}

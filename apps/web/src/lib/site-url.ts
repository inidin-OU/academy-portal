/**
 * The public website (ADR 0282): NEXT_PUBLIC_SITE_URL, else the portal's own host without "portal."
 * in front (portal.academy.example → academy.example). Only for links: the portal never calls it.
 */
export function siteUrl(path = ""): string {
  const base =
    process.env.NEXT_PUBLIC_SITE_URL ??
    (typeof window !== "undefined" && window.location.hostname.startsWith("portal.")
      ? `${window.location.protocol}//${window.location.host.slice("portal.".length)}`
      : "");
  return `${base.replace(/\/$/, "")}${path}`;
}

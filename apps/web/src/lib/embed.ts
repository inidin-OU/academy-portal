import type { PrivacyChoicesView } from "@academy/contracts";

/**
 * Videos on YouTube and Vimeo for slides: recognised from their links, played in the provider's own
 * player. The player loads only after a click on its placeholder, or at once for a provider the
 * person always allows (ADR 0292): loading it sends their IP address to the provider (in the USA)
 * and lets the provider keep data in the browser.
 */

export interface VideoEmbed {
  provider: "youtube" | "vimeo";
  id: string;
  hash?: string;
}

/** The video a link points to (watch, short, embed and share links), or null. */
export function embedOf(link: string): VideoEmbed | null {
  let url: URL;
  try {
    url = new URL(link.trim().startsWith("http") ? link.trim() : `https://${link.trim()}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  const valid = (id: string | null | undefined) => (id && /^[A-Za-z0-9_-]{6,32}$/.test(id) ? id : null);
  if (host === "youtu.be") {
    const id = valid(parts[0]);
    return id ? { provider: "youtube", id } : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const id = valid(
      url.searchParams.get("v") ?? (["embed", "shorts", "live", "v"].includes(parts[0] ?? "") ? parts[1] : null),
    );
    return id ? { provider: "youtube", id } : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const at = parts.findIndex((p) => /^\d{6,12}$/.test(p));
    if (at < 0) return null;
    const hash = url.searchParams.get("h") ?? parts[at + 1];
    return { provider: "vimeo", id: parts[at]!, ...(hash && /^[0-9a-f]{6,32}$/.test(hash) ? { hash } : {}) };
  }
  return null;
}

/** The provider's player for a video: without tracking cookies where the provider offers that, starting at once when asked. */
export function embedSrc(e: VideoEmbed, opts: { autoplay: boolean; loop: boolean }): string {
  if (e.provider === "youtube") {
    const q = new URLSearchParams({
      rel: "0",
      playsinline: "1",
      autoplay: opts.autoplay ? "1" : "0",
      ...(opts.loop ? { loop: "1", playlist: e.id } : {}),
    });
    return `https://www.youtube-nocookie.com/embed/${e.id}?${q}`;
  }
  const q = new URLSearchParams({
    dnt: "1",
    autoplay: opts.autoplay ? "1" : "0",
    loop: opts.loop ? "1" : "0",
    ...(e.hash ? { h: e.hash } : {}),
  });
  return `https://player.vimeo.com/video/${e.id}?${q}`;
}

/** Who runs a player, and where their own privacy information is (for the placeholder). */
export const EMBED_PROVIDERS: Record<VideoEmbed["provider"], { name: string; company: string; privacyUrl: string }> = {
  youtube: { name: "YouTube", company: "Google", privacyUrl: "https://policies.google.com/privacy" },
  vimeo: { name: "Vimeo", company: "Vimeo", privacyUrl: "https://vimeo.com/privacy" },
};

/** Whether the provider's player may load: after a click on its placeholder, or always where the person allowed it. */
export function playerMayLoad(
  choices: PrivacyChoicesView | null | undefined,
  provider: VideoEmbed["provider"],
  clicked: boolean,
): boolean {
  return clicked || Boolean(choices?.embeds[provider]);
}

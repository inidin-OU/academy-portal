"use client";

import { useState, type CSSProperties, type SyntheticEvent } from "react";
import { EMBED_PROVIDERS, type VideoEmbed } from "@/lib/embed";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { setEmbedAllowed } from "@/lib/privacy-choices";
import { noticeLinks, runBy, usePrivacyNotice } from "@/lib/privacy-notices";

/** Clicks on the placeholder are its own: the player around it mustn't take them as "next". */
const own = (e: SyntheticEvent) => e.stopPropagation();

/**
 * The two-click placeholder of a YouTube or Vimeo video (ADR 0292): who plays it, what loading it
 * sends, links to the privacy information, and a button that loads the player. "Always allow"
 * keeps the choice with the person (Account → Data withdraws it). Sized with the slide, like the
 * card it replaces.
 */
export function EmbedConsent({
  embed,
  style,
  radius,
  onLoad,
}: {
  embed: VideoEmbed;
  style: CSSProperties;
  radius: number;
  onLoad: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const { session } = useAuth();
  // Whoever runs the course or deck is responsible for the video in it (ADR 0312).
  const notice = usePrivacyNotice();
  const { links, note } = noticeLinks(i18n, notice, runBy(notice), "video");
  const [always, setAlways] = useState(false);
  const [busy, setBusy] = useState(false);
  const provider = EMBED_PROVIDERS[embed.provider];
  const width = typeof style.width === "number" ? style.width : 640;
  const height = typeof style.height === "number" ? style.height : 360;
  const size = Math.min(width, height);
  const font = Math.max(10, Math.min(size * 0.05, width * 0.03));

  async function load() {
    if (always && session) {
      setBusy(true);
      // The player loads either way: a choice that couldn't be kept is asked for again next time.
      await setEmbedAllowed(session.token, embed.provider, true).catch(() => {});
      setBusy(false);
    }
    onLoad();
  }

  return (
    <div
      data-media
      data-testid="embed-consent"
      role="group"
      aria-label={t("studio.presentations.media.embed.label", { provider: provider.name })}
      onPointerDown={own}
      onClick={own}
      className="absolute overflow-auto bg-gradient-to-br from-slate-800 to-slate-900 text-white"
      style={{ ...style, borderRadius: radius, fontSize: font, padding: font * 1.2 }}
    >
      <div className="flex min-h-full flex-col items-center justify-center text-center" style={{ gap: font * 0.7 }}>
        <span className="flex items-center font-semibold" style={{ gap: font * 0.5 }}>
          <span
            className={`grid place-items-center rounded-full ${embed.provider === "youtube" ? "bg-red-600" : "bg-sky-500"}`}
            style={{ width: font * 2, height: font * 2 }}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" style={{ width: font, height: font }} aria-hidden>
              <path d="M8 5l11 7-11 7z" />
            </svg>
          </span>
          {provider.name}
        </span>
        <p className="max-w-[40em] leading-snug text-slate-200">
          {t("studio.presentations.media.embed.notice", { provider: provider.name, company: provider.company })}
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void load()}
          className="rounded-full bg-white font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-60"
          style={{ padding: `${font * 0.45}px ${font * 1.2}px` }}
          data-testid="embed-load"
        >
          {t("studio.presentations.media.embed.load")}
        </button>
        {session && (
          <label className="flex items-center text-slate-300" style={{ gap: font * 0.4 }}>
            <input
              type="checkbox"
              checked={always}
              onChange={(e) => setAlways(e.target.checked)}
              style={{ width: font, height: font }}
            />
            {t("studio.presentations.media.embed.always", { provider: provider.name })}
          </label>
        )}
        <span className="text-slate-400" style={{ fontSize: font * 0.85 }}>
          {links.map((l) => (
            <span key={l.href + l.label}>
              <a href={l.href} target="_blank" rel="noopener noreferrer" className="underline hover:text-white">
                {l.label}
              </a>
              {" · "}
            </span>
          ))}
          <a
            href={provider.privacyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-white"
          >
            {t("studio.presentations.media.embed.providerPrivacy", { provider: provider.company })}
          </a>
          {note && <span className="block">{note}</span>}
        </span>
      </div>
    </div>
  );
}

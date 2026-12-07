"use client";

import { useEffect, useState } from "react";
import {
  VOICE_VENDOR_NAMES,
  type EmbedProvider,
  type OnceNotice,
  type PrivacyChoicesView,
  type VoiceNoticeVendor,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { I18n } from "@/lib/i18n";
import { loadPrivacyNotice, noticeLinks, runBy, type Responsible } from "@/lib/privacy-notices";

/**
 * My choices about third parties in the browser (ADR 0292), kept with me on the server: video
 * players allowed to load at once, and the speech providers whose notice I saw. Asked once per
 * session and shared by every player and microphone on the page.
 */
const views = new Map<string, Promise<PrivacyChoicesView | null>>();
const known = new Map<string, PrivacyChoicesView>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function load(token: string): Promise<PrivacyChoicesView | null> {
  let asked = views.get(token);
  if (!asked) {
    asked = api.privacyChoices(token).then(
      (v) => (known.set(token, v), v),
      () => (views.delete(token), null),
    );
    views.set(token, asked);
  }
  return asked;
}

function keep(token: string, view: PrivacyChoicesView) {
  known.set(token, view);
  views.set(token, Promise.resolve(view));
  notify();
}

/** My choices, or null while loading (and when they can't be read: then nothing counts as allowed). */
export function usePrivacyChoices(): PrivacyChoicesView | null {
  const { session } = useAuth();
  const token = session?.token;
  const [view, setView] = useState<PrivacyChoicesView | null>(() => (token ? (known.get(token) ?? null) : null));
  useEffect(() => {
    if (!token) return setView(null);
    let live = true;
    const read = () => void load(token).then((v) => live && setView(v));
    read();
    listeners.add(read);
    return () => {
      live = false;
      listeners.delete(read);
    };
  }, [token]);
  return view;
}

/** "Always allow" a video provider, or withdraw it. */
export async function setEmbedAllowed(token: string, provider: EmbedProvider, allowed: boolean): Promise<void> {
  keep(token, await api.setEmbedChoice(token, provider, allowed));
}

export { privacyHref } from "@/lib/privacy-notices";

/** Brand names of who hears the person (shared with the API and the provider register); an own server is named in the messages. */
const VENDOR_NAMES = VOICE_VENDOR_NAMES;

/** The providers as a list in words ("OpenAI and Mistral AI"). */
export function vendorList(i18n: Pick<I18n, "t" | "locale">, vendors: readonly VoiceNoticeVendor[]): string {
  const names = vendors.map((v) => (v === "compatible" ? i18n.t("voice.notice.ownServer") : VENDOR_NAMES[v]));
  try {
    return new Intl.ListFormat(i18n.locale, { type: "conjunction" }).format(names);
  } catch {
    return names.join(", ");
  }
}

/**
 * Vendors whose notice I saw in an older version than today's (ADR 0435). The live avatar has no
 * version of its own here; nothing counts as outdated while the versions can't be read.
 */
async function outdated(token: string, vendors: readonly VoiceNoticeVendor[]): Promise<VoiceNoticeVendor[]> {
  const now = await api.voiceNotice(token).catch(() => null);
  if (!now) return [];
  return vendors.filter((v) => now.vendors.some((n) => n.key === v && n.seen && !n.current));
}

/** Vendors whose notice I haven't seen yet (all of them while my choices can't be read). */
export function unseen(
  view: PrivacyChoicesView | null | undefined,
  vendors: readonly VoiceNoticeVendor[],
): VoiceNoticeVendor[] {
  return vendors.filter((v) => !view?.voiceNotices[v]);
}

export interface VoiceNotice {
  vendors: readonly VoiceNoticeVendor[];
  /** Whose providers: the organisation's or the platform's (null for LiveAvatar, which the course's owner set up). */
  whose: "organisation" | "platform" | null;
  /** Shows the text for the live avatar instead of the speech recognition's. */
  avatar?: boolean;
}

/**
 * Before the microphone sends anything (GDPR Art. 13, ADR 0292): the first time for a provider, a
 * window says who hears the person, what is sent and where the privacy information is. Seen once,
 * it doesn't come again for that provider (on any device); Account → Voice shows it again. True
 * when the person goes on, false when they cancel. `show` asks (components/dialogs.tsx).
 */
export async function ensureVoiceNotice(
  token: string,
  notice: VoiceNotice,
  i18n: Pick<I18n, "t" | "locale">,
  show: (
    message: string,
    options: { title: string; confirm: string; links: { href: string; label: string }[]; note?: string },
  ) => Promise<boolean>,
): Promise<boolean> {
  if (!notice.vendors.length) return true;
  const missing = unseen(await load(token), notice.vendors);
  // A notice seen in an older version comes again once what it says changed (ADR 0435).
  if (!missing.length && !(await outdated(token, notice.vendors)).length) return true;
  const { links, note } = await voiceNoticeLinks(token, notice, i18n);
  const ok = await show(voiceNoticeText(i18n, notice), {
    title: i18n.t("voice.notice.title"),
    confirm: i18n.t("voice.notice.continue"),
    links,
    ...(note ? { note } : {}),
  });
  if (!ok) return false;
  // Seen is seen: a failed save asks again next time, it doesn't stop the person now.
  await api.sawVoiceNotice(token, [...notice.vendors]).then(
    (v) => keep(token, v),
    () => {},
  );
  return true;
}

/**
 * Whose notice it is (ADR 0312): speech on the organisation's providers is the organisation's (its
 * own accounts), on the platform's the platform's (platform sessions and free learners, ADR 0095);
 * a live avatar is the one of whoever runs the course or deck: the organisation in its sessions.
 */
export const voiceResponsible = (notice: VoiceNotice, inOrganisation: boolean): Responsible =>
  notice.whose === "organisation"
    ? "organisation"
    : notice.whose === "platform"
      ? "platform"
      : inOrganisation
        ? "organisation"
        : "platform";

/** The notice's privacy links, the organisation's first where it is responsible. */
export async function voiceNoticeLinks(token: string, notice: VoiceNotice, i18n: Pick<I18n, "t">) {
  const view = await loadPrivacyNotice(token);
  return noticeLinks(
    i18n,
    view,
    voiceResponsible(notice, runBy(view) === "organisation"),
    notice.avatar ? "avatar" : "voice",
  );
}

/** The notice's text, also for Account → Voice. */
export function voiceNoticeText(i18n: Pick<I18n, "t" | "locale">, notice: VoiceNotice): string {
  const providers = vendorList(i18n, notice.vendors);
  if (notice.avatar) return i18n.t("voice.notice.avatar", { providers });
  const whose =
    notice.whose === "platform" ? i18n.t("voice.notice.whosePlatform") : i18n.t("voice.notice.whoseOrganisation");
  return [
    i18n.t("voice.notice.what", { providers }),
    whose,
    i18n.t("voice.notice.live"),
    i18n.t("voice.notice.kept"),
  ].join("\n\n");
}

/**
 * A notice shown once (ADR 0318): true while I haven't put it away, false once I have and while my
 * choices load or can't be read (then it waits rather than flickering in).
 */
export function useOnceNotice(notice: OnceNotice): { show: boolean; putAway: () => void } {
  const { session } = useAuth();
  const view = usePrivacyChoices();
  const [hidden, setHidden] = useState(false);
  const token = session?.token;
  return {
    show: Boolean(token && view && !view.notices?.[notice] && !hidden),
    putAway: () => {
      setHidden(true);
      // Away is away for now; a failed save shows it again next time.
      if (token)
        void api.putNoticeAway(token, notice).then(
          (v) => keep(token, v),
          () => {},
        );
    },
  };
}

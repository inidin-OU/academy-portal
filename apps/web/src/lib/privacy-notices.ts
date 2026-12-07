"use client";

import { useEffect, useState } from "react";
import type { PrivacyNoticeView, PrivacyOrganisationRef } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { I18n } from "@/lib/i18n";
import { siteUrl } from "@/lib/site-url";
import { legalSite, orgLegalHref } from "@/lib/organisation-legal";

/** The platform's privacy policy: the website's (ADR 0282, 0296). */
export const privacyHref = () => siteUrl("/legal/privacy");

/**
 * Who is responsible, in the notices (ADR 0312): where an organisation runs the feature, its
 * privacy notice first and labelled, then the platform's; where the platform does (a free learner's
 * own account, the private companion, the platform's speech providers), only the platform's. An
 * organisation without a notice yet: the platform's link and one neutral line, nothing blocked.
 */
export type Responsible = "organisation" | "platform";
/** What the notice is about, named in the link's label. */
export type NoticePurpose =
  "voice" | "avatar" | "video" | "live" | "captions" | "choices" | "course" | "event" | "class" | "membership";

export interface NoticeLink {
  href: string;
  label: string;
}
export interface NoticeLinks {
  links: NoticeLink[];
  /** "Your organisation has not added its privacy notice yet." */
  note: string | null;
}

const views = new Map<string, Promise<PrivacyNoticeView | null>>();
const known = new Map<string, PrivacyNoticeView>();

/** The session's organisation and its notice, asked once per session (null when it can't be read). */
export function loadPrivacyNotice(token: string): Promise<PrivacyNoticeView | null> {
  let asked = views.get(token);
  if (!asked) {
    asked = api.privacyNotice(token).then(
      (v) => (known.set(token, v), v),
      () => (views.delete(token), null),
    );
    views.set(token, asked);
  }
  return asked;
}

/** Forgets the session's view, after something it holds changed (who the organisation serves, ADR 0485). */
export function forgetPrivacyNotice(token: string) {
  views.delete(token);
  known.delete(token);
}

export function usePrivacyNotice(): PrivacyNoticeView | null {
  const { session } = useAuth();
  const token = session?.token;
  const [view, setView] = useState<PrivacyNoticeView | null>(() => (token ? (known.get(token) ?? null) : null));
  useEffect(() => {
    if (!token) return setView(null);
    let live = true;
    void loadPrivacyNotice(token).then((v) => live && setView(v));
    return () => {
      live = false;
    };
  }, [token]);
  return view;
}

/**
 * Where the organisation's privacy notice opens, in a new tab: its own address, its Termly policy
 * in Termly's viewer, or its own text (ADR 0350) on its website profile while it is listed there,
 * else on the portal's signed-in page, which its own people can open.
 */
export const organisationPrivacyHref = (o: PrivacyOrganisationRef) =>
  !o.privacy ? null : orgLegalHref(o, "privacy", o.privacy, legalSite());

/**
 * Whose a feature is: one the organisation runs (its courses, live sessions, videos, presenters)
 * is the organisation's whenever the session is in one; otherwise the platform's.
 */
export const runBy = (view: PrivacyNoticeView | null): Responsible =>
  view?.organisation ? "organisation" : "platform";

/** The links (and the neutral line) for a notice. */
export function noticeLinks(
  i18n: Pick<I18n, "t">,
  view: PrivacyNoticeView | null,
  who: Responsible,
  purpose: NoticePurpose,
): NoticeLinks {
  const organisation = who === "organisation" ? view?.organisation : null;
  if (!organisation)
    return {
      links: [{ href: privacyHref(), label: i18n.t(`common.privacyLinks.platformResponsible.${purpose}`) }],
      note: null,
    };
  const platform = { href: privacyHref(), label: i18n.t("common.privacyLinks.platform") };
  const href = organisationPrivacyHref(organisation);
  // An internal organisation informs its own people itself (ADR 0485): who is responsible, no "missing".
  if (!href && organisation.audience === "internal" && !view?.external)
    return { links: [platform], note: i18n.t("common.privacyLinks.employer", { organisation: organisation.name }) };
  if (!href)
    return {
      links: [platform],
      note: view?.external
        ? i18n.t("common.privacyLinks.missingNamed", { organisation: organisation.name })
        : i18n.t("common.privacyLinks.missing"),
    };
  return {
    links: [
      { href, label: i18n.t(`common.privacyLinks.organisation.${purpose}`, { organisation: organisation.name }) },
      platform,
    ],
    note: null,
  };
}

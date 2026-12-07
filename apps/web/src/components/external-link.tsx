"use client";

import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from "react";
import { askConfirmChecked } from "@/components/dialogs";
import { LINK_ATTRS, externalHost, leaveTo } from "@/lib/external-links";
import { useI18n, type I18n } from "@/lib/i18n";

type Translate = I18n["t"];

/** Session storage, where the browser has one (none while rendering on the server or when blocked). */
function sessionStore(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Follows a click on a content link (ADR 0336): a link inside the Academy works as it is; one to
 * another website asks first, naming the site, then opens it in a new tab with no opener and no
 * referrer. Ticking the box keeps the notice away for the rest of the session.
 */
export function followContentLink(e: MouseEvent<HTMLElement>, href: string, t: Translate): void {
  // A middle click or a modifier opens a tab the person chose; the link's own attributes hold there.
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const here = window.location.origin;
  if (!externalHost(href, here)) return;
  e.preventDefault();
  void leaveTo(href, {
    here,
    storage: sessionStore(),
    ask: async (host) => {
      const { ok, checked } = await askConfirmChecked(t("common.leaving.message", { host }), {
        title: t("common.leaving.title"),
        confirm: t("common.leaving.open"),
        check: t("common.leaving.quiet"),
      });
      return { ok, quiet: checked };
    },
    open: (url) => void window.open(url, "_blank", "noopener,noreferrer"),
  });
}

/** A link in what people or trainers wrote: new tab, no opener, no referrer, the notice before leaving. */
export function ContentLink({
  href,
  children,
  nofollow,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "target" | "rel" | "referrerPolicy"> & {
  href?: string;
  children?: ReactNode;
  nofollow?: boolean;
}) {
  const { t } = useI18n();
  return (
    <a
      {...rest}
      href={href}
      target={LINK_ATTRS.target}
      rel={nofollow ? `${LINK_ATTRS.rel} nofollow` : LINK_ATTRS.rel}
      referrerPolicy={LINK_ATTRS.referrerPolicy}
      onClick={(e) => {
        rest.onClick?.(e);
        if (!e.defaultPrevented && href) followContentLink(e, href, t);
      }}
    >
      {children}
    </a>
  );
}

/** For rich text drawn by an editor (TipTap): a click handler for its container that catches its links. */
export function onContentLinkClick(t: Translate) {
  return (e: MouseEvent<HTMLElement>) => {
    const a = (e.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null;
    if (a && !a.isContentEditable) followContentLink(e, a.getAttribute("href")!, t);
  };
}

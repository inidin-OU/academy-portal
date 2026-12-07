"use client";

/** The menu's entries: a page (or an entry with pages under it), a main point's list of pages and the whole tree. */
import Link from "next/link";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "@/lib/i18n";
import { followHash } from "@/components/tabs";
import { UnreadBadge } from "@/components/inbox";
import { entryOpen } from "@/lib/nav/build-sections";
import { HELP_PARTS, type NavItem, type NavSection, type SectionKey } from "@/lib/nav/routes";
import { iconOf } from "./icons";
import { SECTION_TONES } from "./tones";

/** What every entry needs to know about the open page and the entries unfolded by hand. */
export interface NavView {
  pathname: string;
  isOpen: (href: string, exact?: boolean) => boolean;
  /** Entries with pages under them, unfolded or folded by hand (otherwise unfolded while one of their pages is open). */
  unfolded: Record<string, boolean>;
  setUnfolded: Dispatch<SetStateAction<Record<string, boolean>>>;
}

export type EntrySize = "side" | "menu";

export const linkClass = (on: boolean, size: EntrySize, tone: SectionKey = "start") =>
  `flex items-center gap-3 rounded-xl px-3 ${size === "side" ? "py-2 text-[15px] short:py-1.5" : "py-3 text-base"} ${
    on
      ? `font-semibold ${SECTION_TONES[tone].active}`
      : `font-medium text-(--nav-muted) hover:bg-(--nav-hover) hover:text-(--nav-strong) ${SECTION_TONES[tone].icon}`
  }`;

/** The pages under an entry, indented beneath it. */
function EntryChildren({ n, view }: { n: NavItem; view: NavView }) {
  const { t } = useI18n();
  const { isOpen, pathname } = view;
  return (
    <div className="mt-0.5 ml-5 space-y-0.5 border-l border-(--nav-border) pl-3">
      {n.children!.map((c) => (
        <Link
          key={c.href}
          href={c.href}
          onClick={(e) => followHash(e, c.href, pathname)}
          aria-current={isOpen(c.href, c.exact) ? "page" : undefined}
          className={`block rounded-lg px-3 py-1.5 text-sm ${isOpen(c.href, c.exact) ? "font-semibold text-(--nav-strong)" : "text-(--nav-muted) hover:bg-(--nav-hover) hover:text-(--nav-strong)"}`}
        >
          {t(c.label)}
        </Link>
      ))}
    </div>
  );
}

/** An entry with pages under it only unfolds them: it opens nothing itself, its pages do. */
function FoldButton({
  n,
  on,
  open,
  size,
  tone,
  view,
}: {
  n: NavItem;
  on: boolean;
  open: boolean;
  size: EntrySize;
  tone: SectionKey;
  view: NavView;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => view.setUnfolded((s) => ({ ...s, [n.href]: !open }))}
      aria-expanded={open}
      className={`w-full text-left ${linkClass(on, size, tone)}`}
    >
      {iconOf(n.href)}
      <span className="min-w-0 flex-1">{t(n.label)}</span>
      <span className="shrink-0 text-(--nav-label)" aria-hidden>
        <svg
          viewBox="0 0 24 24"
          className={`size-4 transition-transform ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </span>
    </button>
  );
}

/** One entry of the menu: a link to its page, or a button that unfolds the pages under it. */
export function NavEntry({
  n,
  size,
  tone = "start",
  view,
}: {
  n: NavItem;
  size: EntrySize;
  tone?: SectionKey;
  view: NavView;
}) {
  const { t } = useI18n();
  const on = entryOpen(n, view.isOpen);
  const showChildren = Boolean(n.children) && (view.unfolded[n.href] ?? on);
  return (
    <div>
      {n.children ? (
        <FoldButton n={n} on={on} open={showChildren} size={size} tone={tone} view={view} />
      ) : (
        <Link
          href={n.href}
          onClick={(e) => followHash(e, n.href, view.pathname)}
          aria-current={on ? "page" : undefined}
          className={linkClass(on, size, tone)}
        >
          {iconOf(n.href)}
          {t(n.label)}
          {n.href === "/inbox" && <UnreadBadge />}
        </Link>
      )}
      {showChildren && <EntryChildren n={n} view={view} />}
    </div>
  );
}

/** A main point's pages, with a heading wherever the group changes (Lernen: learning, tools, progress). */
export function PageList({ sec, size, view }: { sec: NavSection; size: EntrySize; view: NavView }) {
  const { t } = useI18n();
  return (
    <div className="space-y-0.5">
      {sec.items.map((n, i) => (
        <div key={n.href}>
          {n.group && n.group !== sec.items[i - 1]?.group && (
            <p className={`px-3 pb-0.5 text-[11px] font-medium text-(--nav-label) ${i ? "pt-3 short:pt-2" : ""}`}>
              {t(n.group)}
            </p>
          )}
          <NavEntry n={n} size={size} tone={sec.key} view={view} />
        </div>
      ))}
    </div>
  );
}

/** The menu's main points one under another, each with its pages; the help at the end. */
export function NavTree({ sections, size, view }: { sections: NavSection[]; size: EntrySize; view: NavView }) {
  const { t } = useI18n();
  return (
    <>
      {sections.map((s, i) => (
        <div key={s.key} className={i ? "mt-5" : undefined}>
          {sections.length > 1 && (
            <p className="mb-1 px-3 text-xs font-semibold tracking-wide text-(--nav-label) uppercase">{t(s.label)}</p>
          )}
          <PageList sec={s} size={size} view={view} />
        </div>
      ))}
    </>
  );
}

/** The help as the menu's last entry, with its parts under it. */
export const HelpEntry = ({ size, view }: { size: EntrySize; view: NavView }) => (
  <NavEntry n={{ href: "/help", label: "nav.help", children: HELP_PARTS }} size={size} view={view} />
);

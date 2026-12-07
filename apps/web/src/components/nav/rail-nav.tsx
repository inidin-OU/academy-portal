"use client";

/**
 * The menu of everyone who teaches, mentors or runs something: a rail of main points, and beside it the
 * open point's pages, as a second column (unfolded) or a floating panel (folded).
 */
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { BrandLogo } from "@/components/brand";
import { MascotStill } from "@/components/mascot";
import type { NavSection } from "@/lib/nav/routes";
import { navIcons, sectionIcons } from "./icons";
import { PageList, type NavView } from "./nav-entries";
import { SECTION_TONES } from "./tones";
import type { NavPanels } from "./use-nav-state";

type RailState = "on" | "here" | "off";

// "on": its pages are shown (or, with the column closed, the open page is in it); "here": the open page is in it.
const railClass = (state: RailState) =>
  `flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] leading-tight font-medium short:gap-0.5 short:py-1 short:text-[10px] ${
    state === "on"
      ? "bg-(--nav-on) font-semibold text-(--nav-strong)"
      : state === "here"
        ? "text-(--nav-strong) hover:bg-(--nav-hover)"
        : "text-(--nav-muted) hover:bg-(--nav-hover) hover:text-(--nav-strong)"
  }`;

interface Props {
  sections: NavSection[];
  /** The main point of the open page. */
  current: NavSection | undefined;
  collapsed: boolean;
  view: NavView;
  panels: NavPanels;
  /** Where the logo leads: the session's start page. */
  home: string;
  /** Opens the AI companion on its plan. */
  onCompanion: () => void;
}

/** A main point's pages: the second column when unfolded, the floating panel when folded. */
function PagesOf({ sec, view }: { sec: NavSection; view: NavView }) {
  const { t } = useI18n();
  return (
    <>
      <p className="mb-2 px-3 text-xs font-semibold tracking-wide text-(--nav-label) uppercase">{t(sec.label)}</p>
      <PageList sec={sec} size="side" view={view} />
    </>
  );
}

/** A main point in the rail: a link where it has a single page, else a button that opens its pages. */
function RailPoint({
  s,
  open,
  here,
  collapsed,
  view,
  panels,
  onPick,
}: {
  s: NavSection;
  open: boolean;
  here: boolean;
  collapsed: boolean;
  view: NavView;
  panels: NavPanels;
  onPick: () => void;
}) {
  const { t } = useI18n();
  const only = s.items.length === 1 && !s.items[0]!.children ? s.items[0]! : null;
  if (only)
    return (
      <Link
        href={only.href}
        onMouseEnter={() => collapsed && panels.hoverTo(null)}
        onMouseLeave={panels.hoverOff}
        // Back to a one-page area closes the column of another one, also when its page is open already.
        onClick={() => {
          panels.setPicked(null);
          panels.setFlyout(null);
        }}
        aria-current={view.isOpen(only.href, only.exact) ? "page" : undefined}
        className={railClass(here ? "on" : "off")}
      >
        <span
          className={`grid size-9 place-items-center rounded-xl transition short:size-8 ${here ? SECTION_TONES[s.key].on : SECTION_TONES[s.key].chip}`}
        >
          {sectionIcons[s.key]}
        </span>
        {t(s.label)}
      </Link>
    );
  return (
    <button
      type="button"
      onClick={onPick}
      onMouseEnter={() => collapsed && panels.hoverTo(s.key)}
      onMouseLeave={panels.hoverOff}
      onFocus={() => collapsed && panels.setFlyout(s.key)}
      aria-expanded={open}
      aria-controls="nav-pages"
      className={railClass(open ? "on" : here ? (collapsed ? "on" : "here") : "off")}
    >
      <span
        className={`grid size-9 place-items-center rounded-xl transition short:size-8 ${open || (collapsed && here) ? SECTION_TONES[s.key].on : SECTION_TONES[s.key].chip}`}
      >
        {sectionIcons[s.key]}
      </span>
      {t(s.label)}
    </button>
  );
}

/** The card under Lernen's pages that offers the AI companion's plan. */
function AiPromo({ onCompanion }: { onCompanion: () => void }) {
  const { t } = useI18n();
  return (
    // On low windows the card makes way for the pages; the companion's tab at the edge stays.
    <div className="mt-auto rounded-2xl bg-gradient-to-br from-brand-600 to-brand-500 p-4 text-white short:hidden">
      <div className="flex items-center gap-2">
        <MascotStill slot="pose.hello" size={44} />
        <p className="font-semibold">{t("nav.aiPromo.title")}</p>
      </div>
      <p className="mt-1 mb-3 text-sm leading-relaxed text-white/80">{t("nav.aiPromo.text")}</p>
      <button
        type="button"
        onClick={onCompanion}
        className="inline-flex rounded-lg bg-teal-500 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-600"
      >
        {t("nav.aiPromo.action")}
      </button>
    </div>
  );
}

export function RailNav({ sections, current, collapsed, view, panels, home, onCompanion }: Props) {
  const { t } = useI18n();
  const { picked, flyout } = panels;
  const shown = sections.find((s) => s.key === picked) ?? current ?? sections[0];
  // A main point with a single page (Übersicht, Kurse, KI, Team) needs no column of pages: the rail opens the page.
  const singlePage = !shown || (shown.items.length === 1 && !shown.items[0]!.children);
  // A click opens the column (hovering may have opened it already); Escape or leaving the menu closes it.
  const pick = (s: NavSection) => {
    if (collapsed) {
      panels.hoverOff();
      panels.setFlyout(s.key);
    } else panels.setPicked(s.key);
  };
  const floating = collapsed ? (sections.find((s) => s.key === flyout) ?? null) : null;
  return (
    <div className="hidden shrink-0 border-r border-(--nav-border) bg-(--nav-bg) lg:flex">
      <nav
        aria-label={t("nav.menu")}
        className="sticky top-0 z-30 flex h-dvh"
        onMouseLeave={() => (panels.hoverOff(), panels.setFlyout(null))}
        onKeyDown={(e) => e.key === "Escape" && panels.setFlyout(null)}
      >
        <div
          className={`nav-scroll flex w-[5.5rem] flex-col items-center gap-1 px-2 pb-5 short:gap-0.5 short:pb-3 ${collapsed || singlePage ? "pt-5 short:pt-3" : "pt-20 short:pt-3"}`}
        >
          {sections.map((s) => (
            <RailPoint
              key={s.key}
              s={s}
              open={collapsed ? flyout === s.key : s.key === shown?.key}
              here={s.key === current?.key}
              collapsed={collapsed}
              view={view}
              panels={panels}
              onPick={() => pick(s)}
            />
          ))}
          <Link
            href="/help"
            aria-current={view.isOpen("/help") ? "page" : undefined}
            onMouseEnter={() => collapsed && panels.hoverTo(null)}
            onMouseLeave={panels.hoverOff}
            className={`mt-auto ${railClass(view.isOpen("/help") ? "on" : "off")}`}
          >
            {navIcons["/help"]}
            {t("nav.help")}
          </Link>
        </div>
        {floating && (
          <div
            id="nav-pages"
            className="nav-scroll absolute top-0 left-full flex h-dvh w-64 flex-col border-x border-(--nav-border) px-3 py-6 shadow-xl short:py-3"
          >
            <PagesOf sec={floating} view={view} />
          </div>
        )}
        {!collapsed && shown && !singlePage && (
          <div
            id="nav-pages"
            className="nav-scroll flex w-60 flex-col border-l border-(--nav-line) px-3 py-6 short:py-3"
          >
            <div className="px-2 pb-6 short:pb-3">
              <BrandLogo href={home} size={34} tone="nav" />
            </div>
            <PagesOf sec={shown} view={view} />
            {shown.key === "learn" && <AiPromo onCompanion={onCompanion} />}
          </div>
        )}
      </nav>
    </div>
  );
}

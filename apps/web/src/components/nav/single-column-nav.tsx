"use client";

/**
 * The slim student portal's menu (people who only learn): one column of pages, folded to icons with
 * their names on hover, or unfolded with the logo and the names.
 */
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { followHash } from "@/components/tabs";
import { UnreadBadge } from "@/components/inbox";
import { BrandLogo } from "@/components/brand";
import { entryOpen } from "@/lib/nav/build-sections";
import type { NavItem, NavSection, SectionKey } from "@/lib/nav/routes";
import { iconOf } from "./icons";
import { HelpEntry, NavTree, type NavView } from "./nav-entries";
import { SECTION_TONES } from "./tones";
import type { NavPanels } from "./use-nav-state";

/** Folded single column: a page as an icon; its name shows beside it on hover or focus. */
function SlimEntry({
  n,
  tone = "start",
  view,
  panels,
}: {
  n: NavItem;
  tone?: SectionKey;
  view: NavView;
  panels: NavPanels;
}) {
  const { t } = useI18n();
  const on = entryOpen(n, view.isOpen);
  return (
    <Link
      href={n.href}
      onClick={(e) => followHash(e, n.href, view.pathname)}
      onMouseEnter={(e) => panels.showTip(e.currentTarget, t(n.label))}
      onFocus={(e) => panels.showTip(e.currentTarget, t(n.label))}
      onMouseLeave={() => panels.setTip(null)}
      onBlur={() => panels.setTip(null)}
      aria-label={t(n.label)}
      aria-current={on ? "page" : undefined}
      className={`relative grid size-11 shrink-0 place-items-center rounded-xl ${on ? SECTION_TONES[tone].active : `text-(--nav-muted) hover:bg-(--nav-hover) hover:text-(--nav-strong) ${SECTION_TONES[tone].icon}`}`}
    >
      {iconOf(n.href)}
      {n.href === "/inbox" && (
        <span className="absolute -top-1 -right-1">
          <UnreadBadge />
        </span>
      )}
    </Link>
  );
}

interface Props {
  sections: NavSection[];
  collapsed: boolean;
  view: NavView;
  panels: NavPanels;
  /** Where the logo leads: the session's start page. */
  home: string;
}

function FoldedColumn({ sections, view, panels }: Omit<Props, "collapsed" | "home">) {
  const { t } = useI18n();
  const { tip } = panels;
  return (
    <nav
      aria-label={t("nav.menu")}
      className="nav-scroll sticky top-0 flex h-dvh flex-col items-center px-2 py-5 short:py-3"
      onScroll={() => panels.setTip(null)}
    >
      {sections.map((s, i) => (
        <div
          key={s.key}
          className={`flex w-full flex-col items-center gap-1 ${i ? "mt-3 border-t border-(--nav-line) pt-3" : ""}`}
        >
          {s.items.map((n) => (
            <SlimEntry key={n.href} n={n} tone={s.key} view={view} panels={panels} />
          ))}
        </div>
      ))}
      <div className="mt-auto pt-3">
        <SlimEntry n={{ href: "/help", label: "nav.help" }} view={view} panels={panels} />
      </div>
      {tip && (
        <span
          className="pointer-events-none fixed left-[5rem] z-50 -translate-y-1/2 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-white shadow-lg"
          style={{ top: tip.top }}
          aria-hidden
        >
          {tip.label}
        </span>
      )}
    </nav>
  );
}

export function SingleColumnNav({ sections, collapsed, view, panels, home }: Props) {
  const { t } = useI18n();
  return (
    <div
      className={`hidden shrink-0 border-r border-(--nav-border) bg-(--nav-bg) lg:block ${collapsed ? "w-[4.5rem]" : "w-64"}`}
    >
      {collapsed ? (
        <FoldedColumn sections={sections} view={view} panels={panels} />
      ) : (
        <nav aria-label={t("nav.menu")} className="nav-scroll sticky top-0 flex h-dvh flex-col px-4 py-6 short:py-3">
          <div className="px-2 pb-6 short:pb-3">
            <BrandLogo href={home} size={36} tone="nav" />
          </div>
          <NavTree sections={sections} size="side" view={view} />
          <div className="mt-auto pt-6">
            <HelpEntry size="side" view={view} />
          </div>
        </nav>
      )}
    </div>
  );
}

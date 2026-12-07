"use client";

/** The portal's header: the menu buttons, the logo when the menu is folded, the search, the help and the account menu; on small screens the menu below it. */
import Link from "next/link";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "@/lib/i18n";
import { BrandLogo } from "@/components/brand";
import type { NavSection } from "@/lib/nav/routes";
import { AccountMenu } from "./account-menu";
import { ConnectionNotice, HeaderSearch, HelpForPage } from "./header-tools";
import { navIcons } from "./icons";
import { HelpEntry, linkClass, NavTree, type NavView } from "./nav-entries";

interface Props {
  /** The organisation's own header colour (ADR 0403). */
  ownHeader: boolean;
  menuOpen: boolean;
  setMenuOpen: Dispatch<SetStateAction<boolean>>;
  navCollapsed: boolean;
  toggleNav: () => void;
  onSignOut: () => void;
  sections: NavSection[];
  view: NavView;
}

/** Small screens: the menu opened under the header. */
function MobileMenu({ sections, view }: Pick<Props, "sections" | "view">) {
  const { t } = useI18n();
  return (
    <nav
      id="main-menu"
      className="border-t border-(--nav-border) bg-(--nav-bg) px-4 py-3 lg:hidden"
      aria-label={t("nav.menu")}
    >
      <Link href="/search" className={linkClass(view.isOpen("/search"), "menu")}>
        {navIcons["/search"]}
        {t("nav.search")}
      </Link>
      <div className="mt-3">
        <NavTree sections={sections} size="menu" view={view} />
        <div className="mt-5">
          <HelpEntry size="menu" view={view} />
        </div>
      </div>
    </nav>
  );
}

/** The buttons that open the menu on small screens and fold it on large ones. */
function MenuButtons({
  menuOpen,
  setMenuOpen,
  navCollapsed,
  toggleNav,
}: Pick<Props, "menuOpen" | "setMenuOpen" | "navCollapsed" | "toggleNav">) {
  const { t } = useI18n();
  return (
    <>
      <button
        className="-ml-2 grid size-10 place-items-center rounded-md text-(--head-fg) hover:bg-(--head-hover) lg:hidden"
        onClick={() => setMenuOpen((o) => !o)}
        aria-expanded={menuOpen}
        aria-controls="main-menu"
        aria-label={menuOpen ? t("nav.closeMenu") : t("nav.menu")}
      >
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
          {menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      <button
        className="-ml-2 hidden size-10 place-items-center rounded-md text-(--head-muted) hover:bg-(--head-hover) hover:text-(--head-fg) lg:grid"
        onClick={toggleNav}
        aria-pressed={navCollapsed}
        aria-label={navCollapsed ? t("nav.showMenu") : t("nav.hideMenu")}
        title={navCollapsed ? t("nav.showMenu") : t("nav.hideMenu")}
      >
        <svg
          viewBox="0 0 24 24"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d={navCollapsed ? "M9 4v16M13 10l2 2-2 2" : "M9 4v16M15 10l-2 2 2 2"} />
        </svg>
      </button>
    </>
  );
}

export function AppHeader(props: Props) {
  const { ownHeader, menuOpen, navCollapsed, onSignOut, sections, view } = props;
  return (
    <header
      className={
        ownHeader
          ? "sticky top-0 z-20 border-b border-(--head-border) bg-(--head-bg) text-(--head-fg)"
          : "sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur lg:border-transparent lg:bg-white/50"
      }
    >
      <div className="flex h-16 items-center gap-3 px-4 lg:px-10">
        <MenuButtons {...props} />
        <div className={navCollapsed ? "" : "lg:hidden"}>
          <BrandLogo href="/home" size={32} label={false} tone="head" />
        </div>
        <HeaderSearch />
        <div className="ml-auto flex items-center gap-3">
          <ConnectionNotice />
          <HelpForPage />
          <AccountMenu onSignOut={onSignOut} />
        </div>
      </div>
      {menuOpen && <MobileMenu sections={sections} view={view} />}
    </header>
  );
}

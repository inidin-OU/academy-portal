"use client";
import { AgeGate } from "@/components/age";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { lmsOf, useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/features";
import { useI18n, useLanguageReady } from "@/lib/i18n";
import { RealtimeProvider } from "@/lib/realtime";
import { OfflineSync } from "@/components/offline-sync";
import { Cmi5ExitBar } from "@/components/cmi5-exit";
import { SiteFooter } from "@/components/brand";
import { clearOfflineData } from "@/lib/offline";
import { topOf, useAddressHash } from "@/components/tabs";
import { WelcomeWizard } from "@/components/welcome-wizard";
import { IncomingMentoringCall } from "@/components/mentoring/calls";
import { TwoFactorBanner } from "@/components/two-factor-banner";
import { MaintenanceNotice } from "@/components/maintenance-notice";
import { PasskeyOffer } from "@/components/passkey-offer";
import { useAdminScope } from "@/lib/admin-parts";
import { usePortal } from "@/lib/portal";
import { CompanionDock, CompanionProvider, useCompanion } from "@/components/companion-overlay";
import { MascotProvider } from "@/components/mascot";
import { buildSections, entryOpen, openMatcher } from "@/lib/nav/build-sections";
import { guardRedirect, homeOf, learnsOnly } from "@/lib/nav/routes";
import { AppHeader } from "@/components/nav/app-header";
import { RailNav } from "@/components/nav/rail-nav";
import { SingleColumnNav } from "@/components/nav/single-column-nav";
import type { NavView } from "@/components/nav/nav-entries";
import { useCreativeNav, useManagementNav, useNavCollapsed, useNavPanels } from "@/components/nav/use-nav-state";

/**
 * A session from a foreign LMS never opens the portal's frame (its menus ask for much it may not
 * read): it goes to the course it launched.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const router = useRouter();
  const lms = session ? lmsOf(session) : null;
  useEffect(() => {
    if (lms?.course) router.replace(`/lms/${lms.course}`);
  }, [lms?.course, router]);
  if (lms) return null;
  return <PortalFrame>{children}</PortalFrame>;
}

function PortalFrame({ children }: { children: ReactNode }) {
  return (
    <CompanionProvider>
      <MascotProvider>
        <AppShell>{children}</AppShell>
      </MascotProvider>
    </CompanionProvider>
  );
}

/** Lessons, Creative Space rooms, presentations, diagrams and whiteboards use the whole width: a workplace, not a page. */
const isImmersive = (pathname: string) =>
  pathname.startsWith("/learn/") || /^\/(creative|presentations|diagrams|whiteboard)\/[0-9a-f-]{36}/.test(pathname);

/** The page's frame: the menu (lib/nav builds it, components/nav draws it), the header, notices and the page. */
function AppShell({ children }: { children: ReactNode }) {
  const { session, ready, signOut, others } = useAuth();
  const scope = useAdminScope();
  const companion = useCompanion();
  const { t, locale } = useI18n();
  const languageReady = useLanguageReady();
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  // Entries with pages under them, unfolded or folded by hand (otherwise unfolded while one of their pages is open).
  const [unfolded, setUnfolded] = useState<Record<string, boolean>>({});
  const immersive = isImmersive(pathname);
  // The help reads like the docs site: its navigation, the page and "On this page" side by side, wider than other pages.
  const wide = pathname === "/help";
  // The token's signature tells one sign-in from the next.
  const [navCollapsed, toggleNav] = useNavCollapsed(session?.token.slice(-24) ?? "");
  // An organisation's own header colour (ADR 0403): a solid bar instead of the frosted white one.
  const { brand } = usePortal();
  const ownHeader = Boolean(brand?.enabled && brand.headerColor);
  const panels = useNavPanels(pathname);
  // The page's tab (the menu marks it), without the tabs inside it.
  const hash = topOf(useAddressHash());
  const features = useFeatures();
  const creative = useCreativeNav(session, pathname);
  // The AI companion only while the platform's AI is on and the organisation offers it to the person
  // (staff always): hidden until that is known.
  const manager = useManagementNav(session, pathname);

  useEffect(() => {
    if (ready && !session) router.replace("/login");
  }, [ready, session, router]);
  // A new page closes the menu.
  const [page, setPage] = useState(pathname);
  if (page !== pathname) {
    setPage(pathname);
    setMenuOpen(false);
  }
  // The API refuses these anyway; this spares students an error page.
  useEffect(() => {
    const to = guardRedirect(session, pathname);
    if (to) router.replace(to);
  }, [session, pathname, router]);

  if (!session) return null;

  const user = session.user;
  // Signed in without an organisation: my learning everywhere and the account.
  const platformOnly = session.kind === "account";
  const sections = buildSections({ user, kind: session.kind, scope, features, manager, creative }, t, locale);
  const isOpen = openMatcher(sections, { pathname, hash }, { user, scope });
  const current = sections.find((s) => s.items.some((i) => entryOpen(i, isOpen)));
  const view: NavView = { pathname, isOpen, unfolded, setUnfolded };
  const doSignOut = () => {
    void clearOfflineData();
    // Another account signed in on this device takes over; the last one goes to the sign-in page.
    const next = others[0];
    signOut();
    if (next) window.location.assign(homeOf(next));
    else router.replace("/login");
  };

  return (
    <RealtimeProvider token={session.token}>
      <div className="flex min-h-dvh">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2"
        >
          {t("nav.skipToContent")}
        </a>
        {learnsOnly(user) ? (
          <SingleColumnNav
            sections={sections}
            collapsed={navCollapsed}
            view={view}
            panels={panels}
            home={homeOf(session)}
          />
        ) : (
          <RailNav
            sections={sections}
            current={current}
            collapsed={navCollapsed}
            view={view}
            panels={panels}
            home={homeOf(session)}
            onCompanion={() => companion.show("plan")}
          />
        )}
        <div className="app-canvas flex min-w-0 flex-1 flex-col" data-tone={current?.key ?? "start"}>
          <AppHeader
            ownHeader={ownHeader}
            menuOpen={menuOpen}
            setMenuOpen={setMenuOpen}
            navCollapsed={navCollapsed}
            toggleNav={toggleNav}
            onSignOut={doSignOut}
            sections={sections}
            view={view}
          />
          {/* Without an organisation there is no wizard, but the notice on sensitive information still comes once (ADR 0349). */}
          <WelcomeWizard key={session.token} onSignOut={doSignOut} noticeOnly={platformOnly} />
          {!platformOnly && (
            <>
              <Cmi5ExitBar token={session.token} />
              <OfflineSync token={session.token} />
              <IncomingMentoringCall />
            </>
          )}
          {/* The companion for free learners too, also without an organisation (ADR 0340): it shows once the portal offers it. */}
          <CompanionDock />
          <main
            id="main"
            className={
              immersive
                ? "flex w-full flex-1 flex-col px-4 py-4 pr-8 lg:pr-12 lg:pl-6 xl:h-[calc(100dvh-4rem-1px)] xl:flex-none"
                : `mx-auto w-full ${wide ? "max-w-[100rem]" : "max-w-6xl"} flex-1 px-4 py-6 pr-8 sm:py-8 lg:px-10`
            }
          >
            <MaintenanceNotice />
            {!immersive && <TwoFactorBanner />}
            {!immersive && <PasskeyOffer />}
            <AgeGate />
            {/* The page waits for the visitor's language, so that what it says early (a 404, a refusal) is in it. */}
            {languageReady ? children : <div aria-busy="true" className="min-h-32" />}
          </main>
          <div className={immersive ? "xl:hidden" : ""}>
            <SiteFooter />
          </div>
        </div>
      </div>
    </RealtimeProvider>
  );
}

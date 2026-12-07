"use client";
// The learning companion's dock: the tab on the window's edge and the drawer with its areas (ADR 0219).
import { LanguagesPanel } from "./language-trainer";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { CompanionTalkContext, type CompanionTalk } from "@/lib/companion-talk";
import { useFeatures } from "@/lib/features";
import { useI18n } from "@/lib/i18n";
import { CompanionNotices } from "./companion-notices";
import { MentorPanel } from "./mentor-panel";
import { MascotStill, useMascot } from "./mascot";
import { type CompanionMode, useCompanion } from "./companion-context";
export { type CompanionMode, useCompanion, CompanionProvider } from "./companion-context";

/** The portrait of each area, with its accessory (ADR 0368, plan 7.1); without one in the set, the plain portrait. */
const AREA_PORTRAIT: Record<CompanionMode, string> = {
  courses: "role.courses.portrait",
  plan: "role.plan.portrait",
  languages: "role.languages.portrait",
  knowledge: "role.knowledge.portrait",
  me: "portrait",
};

/**
 * The greeting on the drawer's first opening in this page (ADR 0368): the figure waves and says who
 * it is, by the name the operator gave it, or as the AI learning assistant without one. It says it
 * is an AI; it never asks the person to stay or come back.
 */
function Greeting({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { view } = useMascot();
  return (
    <div
      className="flex items-start gap-3 border-b border-slate-200 bg-brand-50/60 px-4 py-3 text-sm dark:border-slate-800 dark:bg-brand-700/10"
      data-testid="companion-greeting"
    >
      <MascotStill slot="pose.hello" size={64} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {view?.name ? t("mascot.greeting.named", { name: view.name }) : t("mascot.greeting.neutral")}
        </p>
        <p className="mt-1 text-slate-600 dark:text-slate-300">{t("mascot.greeting.text")}</p>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        aria-label={t("mascot.greeting.close")}
        title={t("mascot.greeting.close")}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          className="size-4"
          aria-hidden
        >
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  );
}

/** The companion's areas as line icons: courses a book, the learning path a route, languages a globe, the organisation's knowledge a building, me a person. */
function TabIcon({ mode, large = false }: { mode: CompanionMode; large?: boolean }) {
  const paths: Record<CompanionMode, ReactNode> = {
    courses: (
      <>
        <path d="M2 5.5A1.5 1.5 0 0 1 3.5 4H9a3 3 0 0 1 3 3v13a2.5 2.5 0 0 0-2.5-2.5H2z" />
        <path d="M22 5.5A1.5 1.5 0 0 0 20.5 4H15a3 3 0 0 0-3 3v13a2.5 2.5 0 0 1 2.5-2.5H22z" />
      </>
    ),
    plan: (
      <>
        <circle cx="6" cy="19" r="2" />
        <circle cx="18" cy="5" r="2" />
        <path d="M8 19h8.5a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7H16" />
      </>
    ),
    languages: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
      </>
    ),
    knowledge: (
      <>
        <path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16" />
        <path d="M15 9h3a2 2 0 0 1 2 2v10M3 21h18M8 7h3M8 11h3M8 15h3" />
      </>
    ),
    me: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={large ? "size-6" : "size-5"}
      aria-hidden
    >
      {paths[mode]}
    </svg>
  );
}

/** Each area's colour: a soft badge, and filled with a ring while it is open. */
const AREA_COLOURS: Record<CompanionMode, { idle: string; open: string }> = {
  courses: {
    idle: "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/40 dark:text-emerald-200",
    open: "bg-emerald-600 text-white ring-4 ring-emerald-200 dark:ring-emerald-800",
  },
  plan: {
    idle: "bg-violet-50 text-violet-700 hover:bg-violet-100 dark:bg-violet-900/40 dark:text-violet-200",
    open: "bg-violet-600 text-white ring-4 ring-violet-200 dark:ring-violet-800",
  },
  languages: {
    idle: "bg-sky-50 text-sky-700 hover:bg-sky-100 dark:bg-sky-900/40 dark:text-sky-200",
    open: "bg-sky-600 text-white ring-4 ring-sky-200 dark:ring-sky-800",
  },
  knowledge: {
    idle: "bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-900/40 dark:text-amber-200",
    open: "bg-amber-600 text-white ring-4 ring-amber-200 dark:ring-amber-800",
  },
  me: {
    idle: "bg-pink-50 text-pink-700 hover:bg-pink-100 dark:bg-pink-900/40 dark:text-pink-200",
    open: "bg-pink-600 text-white ring-4 ring-pink-200 dark:ring-pink-800",
  },
};

/**
 * The learning companion, always at hand: a tab with its name on the right edge of
 * the window, a third of the height up so it covers neither the footer nor the side bars, slides
 * the companion out from the side with everything it offers — questions about the courses,
 * planning what to learn, the organisation's knowledge, and what it knows about the person.
 */
export function CompanionDock() {
  const { session } = useAuth();
  const features = useFeatures();
  const { t } = useI18n();
  const { open, mode, show, hide } = useCompanion();
  const [unread, setUnread] = useState(0);
  // A lesson and a live room fill the screen above this tab; the lesson has the companion as its "Mentor" tab.
  const pathname = usePathname();
  const inRoom = /^\/(learn|live)\//.test(pathname ?? "");
  // The drawer's content mounts on first opening and stays, so it can slide out and back in.
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (open) setSeen(true);
  }, [open]);
  /** The greeting shows on the first opening only, until it is closed or the drawer is. */
  const [greeting, setGreeting] = useState<"due" | "shown" | "done">("due");
  useEffect(() => {
    if (open && greeting === "due") setGreeting("shown");
    if (!open && greeting === "shown") setGreeting("done");
  }, [open, greeting]);
  /** The areas opened so far stay mounted (hidden when not shown), so a conversation in one goes on while the person looks at another. */
  const [visited, setVisited] = useState<CompanionMode[]>([]);
  useEffect(() => {
    if (open) setVisited((v) => (v.includes(mode) ? v : [...v, mode]));
  }, [open, mode]);
  /** A conversation running in one of the areas (ADR 0219 addendum). */
  const [talk, setTalk] = useState<(CompanionTalk & { area: CompanionMode }) | null>(null);
  const reporters = useMemo(() => {
    const make = (area: CompanionMode) => (t: CompanionTalk | null) =>
      setTalk((cur) => (t ? { ...t, area } : cur?.area === area ? null : cur));
    return {
      courses: make("courses"),
      plan: make("plan"),
      knowledge: make("knowledge"),
      languages: make("languages"),
      me: make("me"),
    } satisfies Record<CompanionMode, (t: CompanionTalk | null) => void>;
  }, []);

  useEffect(() => {
    if (!session || !features?.aiCompanion) return;
    api.companionNotices(session.token).then(
      (r) => setUnread(r.notices.filter((n) => !n.read).length),
      () => setUnread(0),
    );
  }, [session, features?.aiCompanion, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, hide]);

  if (!session || !features?.aiCompanion) return null;
  const tabs: DockTab[] = [
    { id: "courses", label: t("mentor.scope.courses") },
    { id: "plan", label: t("mentor.scope.plan") },
    { id: "languages", label: t("trainer.tab") },
    ...(features.askKnowledge ? [{ id: "knowledge" as const, label: t("mentor.scope.knowledge") }] : []),
    { id: "me", label: t("mentor.dock.me") },
  ];

  return (
    <>
      {!inRoom && launcherElement(t, { open, unread, talk, show })}
      {open && <div className="fixed inset-0 z-40 hidden bg-slate-900/20 sm:block" onClick={hide} aria-hidden />}
      <section
        role="dialog"
        aria-label={t("mentor.dock.title")}
        aria-hidden={!open}
        inert={!open}
        className={`fixed inset-y-0 right-0 z-50 flex w-full flex-col overflow-hidden bg-white shadow-2xl transition-transform duration-300 ease-out sm:w-[540px] sm:max-w-[calc(100vw-2rem)] sm:border-l sm:border-slate-200 dark:bg-slate-900 dark:sm:border-slate-800 ${open ? "translate-x-0" : "translate-x-full"}`}
        data-testid="companion-overlay"
      >
        {seen && (
          <>
            <header className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="flex min-w-0 items-center gap-2">
                <MascotStill slot={AREA_PORTRAIT[mode]} size={28} className="rounded-full" />
                <h2 className="truncate font-semibold">
                  {t("mentor.dock.title")}
                  {/* The tabs are icons: the open one is named here. */}
                  <span className="font-normal text-slate-500 dark:text-slate-400">
                    {" "}
                    · {tabs.find((tab) => tab.id === mode)?.label}
                  </span>
                </h2>
              </div>
              <button
                type="button"
                onClick={hide}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label={t("mentor.dock.close")}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  className="size-5"
                  aria-hidden
                >
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </header>
            {greeting === "shown" && <Greeting onClose={() => setGreeting("done")} />}
            {/* Coloured badges with their name on hover, spread over the width; more areas can come without a long row of words. */}
            <div
              className="flex flex-wrap items-center justify-evenly gap-2 border-b border-slate-200 px-2 py-3 dark:border-slate-800"
              role="tablist"
              aria-label={t("mentor.scope.label")}
            >
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === tab.id}
                  aria-label={tab.label}
                  title={tab.label}
                  onClick={() => show(tab.id)}
                  data-testid={`companion-tab-${tab.id}`}
                  className={`relative inline-flex shrink-0 items-center justify-center rounded-full transition-all ${mode === tab.id ? `size-12 ${AREA_COLOURS[tab.id].open}` : `size-10 ${AREA_COLOURS[tab.id].idle}`}`}
                >
                  <TabIcon mode={tab.id} large={mode === tab.id} />
                  {tab.id === "me" && unread > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-4 rounded-full border-2 border-white bg-red-600 px-1 text-[10px] leading-3 text-white dark:border-slate-900">
                      {unread}
                    </span>
                  )}
                  {talk?.area === tab.id && mode !== tab.id && (
                    <span
                      className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-white bg-emerald-400 dark:border-slate-900"
                      aria-hidden
                    />
                  )}
                </button>
              ))}
            </div>
            {talk && talk.area !== mode && talkBandElement(t, { talk, tabs, show })}
            {(visited.includes(mode) ? visited : [...visited, mode]).map((area) => (
              <CompanionTalkContext.Provider key={area} value={reporters[area]}>
                <div
                  className={area === mode ? "flex min-h-0 flex-1 flex-col" : "hidden"}
                  data-testid={`companion-area-${area}`}
                >
                  {areaElement(t, area, hide)}
                </div>
              </CompanionTalkContext.Provider>
            ))}
            {features.companionOrganisationAi && (
              <p className="border-t border-slate-200 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">
                {t("mentor.orgAi")}
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];
/** A tab of the drawer: its area and name. */
type DockTab = { id: CompanionMode; label: string };

/** An area's content: the language trainer, the person's own page, or the mentor (with its intro where it has one). */
function areaElement(t: T, area: CompanionMode, hide: () => void) {
  return area === "languages" ? (
    <LanguagesPanel />
  ) : area === "me" ? (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm">
      <CompanionNotices />
      <p className="text-slate-600 dark:text-slate-300">{t("mentor.dock.meIntro")}</p>
      <Link
        href="/mentor/memory"
        onClick={hide}
        className="inline-block font-medium text-brand-700 hover:underline dark:text-brand-100"
      >
        {t("mentor.memory.link")} →
      </Link>
    </div>
  ) : (
    <>
      {area === "plan" && <p className="px-4 pt-3 text-xs text-slate-500">{t("mentor.scope.planIntro")}</p>}
      {area === "knowledge" && <p className="px-4 pt-3 text-xs text-slate-500">{t("mentor.scope.knowledgeIntro")}</p>}
      <MentorPanel scope={area} className="min-h-0 flex-1 rounded-none border-0" />
    </>
  );
}

/** What the band about a conversation in another area needs. */
interface TalkBandOf {
  talk: CompanionTalk & { area: CompanionMode };
  tabs: DockTab[];
  show: (mode?: CompanionMode) => void;
}

/** A conversation goes on in another area: where, its phase, and going back to it or stopping it. */
function talkBandElement(t: T, { talk, tabs, show }: TalkBandOf) {
  return (
    <div
      className="flex flex-wrap items-center gap-2 border-b border-sky-200 bg-sky-50 px-4 py-2 text-xs text-sky-900 dark:border-sky-800 dark:bg-sky-900/40 dark:text-sky-100"
      role="status"
      data-testid="companion-talk-band"
    >
      <span className="font-medium">
        {t("voice.conversation.runningIn", { area: tabs.find((tab) => tab.id === talk.area)?.label ?? "" })}
      </span>
      <span className="text-sky-700 dark:text-sky-200">
        {t(
          `voice.conversation.${talk.phase === "starting" ? "listening" : talk.phase}` as "voice.conversation.listening",
        )}
      </span>
      <span className="flex-1" />
      <button type="button" className="underline hover:no-underline" onClick={() => show(talk.area)}>
        {t("voice.conversation.back")}
      </button>
      <button type="button" className="underline hover:no-underline" onClick={() => talk.stop()}>
        {t("voice.conversation.stop")}
      </button>
    </div>
  );
}

/** What the tab on the window's edge needs. */
interface LauncherOf {
  open: boolean;
  unread: number;
  talk: (CompanionTalk & { area: CompanionMode }) | null;
  show: (mode?: CompanionMode) => void;
}

/** The tab on the window's edge that opens the companion: its face, name, news and a running conversation. */
function launcherElement(t: T, { open, unread, talk, show }: LauncherOf) {
  return (
    <button
      type="button"
      onClick={() => show(unread ? "me" : undefined)}
      className={`fixed right-0 bottom-[33.333dvh] z-40 flex w-6 flex-col items-center gap-2 rounded-l-xl bg-brand-600 px-0 py-3 text-white lg:w-10 lg:px-2 shadow-lg transition-transform duration-300 hover:bg-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${open ? "translate-x-full" : ""} ${talk ? "animate-pulse" : ""}`}
      aria-label={unread ? t("mentor.dock.openWithNews", { count: unread }) : t("mentor.dock.open")}
      aria-expanded={open}
      title={t("mentor.dock.open")}
      tabIndex={open ? -1 : 0}
      data-testid="companion-launcher"
    >
      {/* The companion's face (ADR 0365) beside its name, which says it is an AI. Below lg only the face, in a
          narrow handle that the page leaves room for (layout.tsx): it covers nothing; the name stays the
          button's (aria-label, title). */}
      <MascotStill slot="portrait" size={24} className="rounded-full" />
      <span
        className="hidden rotate-180 text-xs font-semibold tracking-wide whitespace-nowrap [writing-mode:vertical-rl] lg:inline"
        aria-hidden
      >
        {t("mentor.dock.tab")}
      </span>
      {/* A conversation goes on while the companion is closed: the microphone is still open. */}
      {talk && (
        <span
          className="absolute -bottom-1.5 -left-1.5 size-3.5 rounded-full border-2 border-white bg-emerald-400"
          title={t("voice.conversation.running")}
          aria-hidden
        />
      )}
      {unread > 0 && (
        <span
          className="absolute -top-2 -left-2 flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-semibold"
          aria-hidden
        >
          {unread}
        </span>
      )}
    </button>
  );
}

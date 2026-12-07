/**
 * The portal's page register for the menu and its guards: which pages belong to whom, the menu's
 * main points and entries, and where a person is sent from a page that isn't theirs. The menu
 * (build-sections.ts), the frame's guard (app/(app)/layout.tsx) and the icons (components/nav/icons.tsx)
 * all read from here.
 */
import {
  can,
  dutyRoles,
  hasDuty,
  isStaff,
  rolesOf,
  seesCompliance,
  type AuthResponse,
  type RoleHolder,
} from "@academy/contracts";
import type { MessageKey } from "@/lib/i18n";
import { INTERNAL_PAGES, isUnder } from "@/lib/learner-pages";

/** The menu's main points, in the rail's order. */
export type SectionKey = "start" | "learn" | "exchange" | "teach" | "people" | "manage" | "finance";

/** A page under a menu entry (a tab of the page, or a page of the area). */
export interface NavChild {
  href: string;
  label: MessageKey;
  exact?: boolean;
}

export interface NavItem {
  href: string;
  label: MessageKey;
  /** Open only on this page itself, not on the pages under it. */
  exact?: boolean;
  /** Stays first (a section's overview); the others follow in alphabetical order. */
  pin?: boolean;
  /** Tabs of the page, shown under it (Studio). */
  children?: NavChild[];
  /** The heading it stands under within its main point (Lernen: learning, tools, progress). */
  group?: MessageKey;
}

/** A main point of the menu with its pages. */
export interface NavSection {
  key: SectionKey;
  label: MessageKey;
  items: NavItem[];
}

/** The knowledge page's parts under its menu entry, once knowledge sources are on. */
export const KNOWLEDGE_NAV = {
  children: (["connectors", "sources", "uploads", "documents", "review", "topics", "access"] as const).map((x) => ({
    href: `/admin/knowledge#${x}`,
    label: `knowledge.tabs.${x}` as const,
  })),
};

/** Help: the documentation, and one's support tickets. */
export const HELP_PARTS: NavChild[] = [
  { href: "/help", label: "help.parts.docs", exact: true },
  { href: "/help/tickets", label: "help.parts.tickets" },
  { href: "/help/reports", label: "notices.mine.title" },
];

/** The account menu's links. */
export const ACCOUNT_LINKS: { href: string; label: MessageKey }[] = [
  { href: "/account#profile", label: "account.tabs.profile" },
  { href: "/account#security", label: "account.tabs.security" },
  { href: "/account#assistants", label: "account.tabs.assistants" },
  { href: "/account#data", label: "account.tabs.data" },
  { href: "/help", label: "nav.help" },
];

/** Pages for teaching and running the organisation; people who only learn are sent home from them. */
export const STAFF_PAGES = [
  "/tickets",
  "/author",
  "/knowledge-uploads",
  "/material-kits",
  "/course-studio",
  "/studio",
  "/presentations",
  "/translate",
  "/whiteboard",
  "/diagrams",
  "/classes",
  "/students",
  "/analytics",
  "/compliance",
  "/admin",
  "/knowledge",
];

/** Each role opens its area: teaching for trainers, insights for trainers and administrators, compliance for trainers and HR, running the organisation for administrators. */
// /students too: a learner's progress is for those who teach, not for administrators.
export const TEACH_PAGES = [
  "/author",
  "/material-kits",
  "/course-studio",
  "/studio",
  "/presentations",
  "/translate",
  "/whiteboard",
  "/diagrams",
  "/classes",
  "/students",
];
export const STAFF_ONLY_PAGES = ["/analytics"];
export const MANAGE_PAGES = ["/admin", "/knowledge", "/tickets"];

/**
 * A session without an organisation (students who haven't joined one) has only these pages.
 * Pro (ADR 0100) is shown to everyone who learns there.
 */
export const ACCOUNT_PAGES = [
  "/creative",
  "/community",
  "/learning",
  "/mentor",
  "/purchases",
  "/premium",
  "/planner",
  "/flashcards",
  "/my-documents",
  "/insights",
  "/lab",
  "/inbox",
  "/trash",
  "/account",
  "/help",
];

/** Who learns here: students and mentees, and trainers and mentors (live sessions, their own courses); administrators, accounting and HR alone don't. */
export const learns = (user: RoleHolder) => rolesOf(user).some((r) => !dutyRoles.includes(r));
/** Mentoring is for mentees and mentors; administrators come only for its prices. */
export const inMentoring = (user: RoleHolder) => can(user, "mentor") || rolesOf(user).includes("mentee");
/** Students and mentees (nothing to teach, mentor or manage) get the slim student portal. */
export const learnsOnly = (user: RoleHolder) => !can(user, "teach") && !can(user, "mentor") && !hasDuty(user);

/** Where a session starts: an account without an organisation and a learner go to My learning. */
export const homeOf = (s: AuthResponse) => (s.kind === "account" || s.kind === "learner" ? "/learning" : "/home");

/** Whether one of an organisation's people may not open the page for their roles. */
function barredByRole(user: RoleHolder, under: (pages: string[]) => boolean) {
  return (
    (under(TEACH_PAGES) && !can(user, "teach")) ||
    (under(STAFF_ONLY_PAGES) && !isStaff(user)) ||
    (under(["/compliance"]) && !seesCompliance(user)) ||
    (under(MANAGE_PAGES) && !hasDuty(user)) ||
    (under(["/mentoring"]) && !inMentoring(user) && !can(user, "manageFinance"))
  );
}

/**
 * Where the frame sends a session away from a page that isn't for it, or null when it may stay. The API
 * refuses these pages anyway; this spares students an error page.
 */
export function guardRedirect(session: AuthResponse | null | undefined, pathname: string): string | null {
  if (!session) return null;
  const under = (pages: string[]) => isUnder(pathname, pages);
  if (session.kind === "account") return under(ACCOUNT_PAGES) ? null : "/learning";
  if (session.kind === "learner") return under([...STAFF_PAGES, ...INTERNAL_PAGES]) ? "/learning" : null;
  if (learnsOnly(session.user) && under(STAFF_PAGES)) return "/home";
  return barredByRole(session.user, under) ? "/home" : null;
}

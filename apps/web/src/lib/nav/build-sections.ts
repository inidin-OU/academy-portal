/**
 * The menu a person sees: its main points (routes.ts SectionKey) and their pages, from the person's roles,
 * the kind of session, how the platform runs and what the organisation has switched on. Pure, so the
 * roles → menu rules are tested (build-sections.test.ts).
 */
import { can, rolesOf, type AuthResponse, type MyFeatures } from "@academy/contracts";
import { adminEntry, adminPartOf, sectionsFor, type AdminPart, type AdminScope } from "@/lib/admin-parts";
import type { MessageKey } from "@/lib/i18n";
import { RETENTION_PARTS } from "@/lib/retention-parts";
import { KNOWLEDGE_NAV, learns, type NavItem, type NavSection, type SectionKey } from "./routes";

/** What the menu depends on besides the roles. */
export interface NavContext {
  user: AuthResponse["user"];
  kind: AuthResponse["kind"];
  scope: AdminScope;
  features: MyFeatures | null;
  /** The person leads a team (line management on). */
  manager: boolean;
  /** Creative Space is open to the person. */
  creative: boolean;
}

const L: MessageKey = "nav.headings.learning",
  TOOLS: MessageKey = "nav.headings.tools",
  PROGRESS: MessageKey = "nav.headings.progress";
const TEACHING: MessageKey = "nav.headings.teaching",
  MENTORING: MessageKey = "nav.headings.mentoring";

type Entry = NavItem | false | undefined;

const item = (href: string, label: MessageKey, group?: MessageKey, extra: Partial<NavItem> = {}): NavItem => ({
  href,
  label,
  ...(group ? { group } : {}),
  ...extra,
});

/** The overview: the dashboard of what is going on (ADR 0135); without an organisation, one's learning everywhere. */
const startItems = (internal: boolean): Entry[] => [
  internal
    ? item("/home", "nav.home", undefined, { pin: true })
    : item("/learning", "nav.myLearning", undefined, { pin: true }),
];

/** Learning: what one learns with, and how far one got. */
function learnItems(c: NavContext): Entry[] {
  const platformOnly = c.kind === "account";
  const internal = !platformOnly && c.kind !== "learner";
  const org = !platformOnly;
  // The Pro tools: not in a single instance, which has no free learners (ADR 0269).
  const pro = !internal && c.scope.mode === "saas";
  const mentee = rolesOf(c.user).includes("mentee");
  return [
    !internal && item("/", "nav.findCourses", L),
    internal && item("/my-courses", "nav.myCourses", L),
    // A learner from the catalog joins public classes and is put in private ones (ADR 0085).
    org && item("/my-classes", "nav.myClasses", L),
    org && item("/live", "nav.live", L),
    org && mentee && item("/mentoring", "nav.mentors", L),
    c.creative && item("/creative", "creative.title", L),
    pro && item("/planner", "nav.planner", TOOLS),
    pro && item("/flashcards", "nav.flashcards", TOOLS),
    pro && item("/my-documents", "nav.myDocuments", TOOLS),
    org && item("/notes", "nav.notes", TOOLS),
    org && item("/downloads", "nav.downloads", TOOLS),
    // What the person deleted waits there 30 days (ADR 0325).
    item("/trash", "trash.title", TOOLS),
    item("/lab", "nav.lab", TOOLS),
    pro && item("/insights", "nav.myInsights", PROGRESS),
    internal && item("/development", "nav.mySkills", PROGRESS),
    internal && item("/evidence", "nav.myEvidence", PROGRESS),
  ];
}

/** The exchange: the board for everyone (it gathers the classes' conversations too), groups and messages. */
const exchangeItems = (c: NavContext, internal: boolean, hasLearn: boolean): Entry[] => [
  item("/community", "community.nav"),
  internal && item("/hubs", "nav.groups"),
  item("/inbox", "nav.inbox"),
  c.creative && !hasLearn && item("/creative", "creative.title"),
];

/** Teaching: trainers prepare courses and run their classes; mentors accompany their mentees. */
function teachItems(c: NavContext): Entry[] {
  const { user } = c;
  const mentor = can(user, "mentor") && item("/mentoring", "nav.mentors", MENTORING);
  if (!can(user, "teach")) return [mentor];
  return [
    item("/author", "nav.teach", TEACHING),
    item("/classes", "nav.classes", TEACHING),
    item("/course-studio", "nav.courseStudio", TEACHING),
    item("/material-kits", "nav.materialKits", TEACHING),
    // Trainers bring their own material into the organisation's knowledge; an administrator decides it (ADR 0400).
    c.features?.companyKnowledge && item("/knowledge-uploads", "nav.knowledgeUploads", TEACHING),
    item("/evaluations", "evaluations.title", TEACHING),
    !can(user, "manageOrg") && item("/analytics", "nav.insights", TEACHING),
    !can(user, "manageHr") && item("/reports", "reports.title", TEACHING),
    !can(user, "manageHr") && item("/compliance", "nav.compliance", TEACHING),
    item("/studio", "nav.studio", TOOLS, {
      children: [
        { href: "/studio#recordings", label: "studio.tabs.recordings" },
        { href: "/studio#edit", label: "studio.tabs.edit" },
        { href: "/studio#avatars", label: "studio.tabs.avatars" },
      ],
    }),
    item("/presentations", "nav.presentations", TOOLS),
    item("/translate", "nav.translate", TOOLS),
    item("/whiteboard", "nav.whiteboard", TOOLS),
    item("/diagrams", "nav.diagrams", TOOLS),
    mentor,
  ];
}

/** People development (internal organisations): HR and line managers. */
function peopleItems(c: NavContext): Entry[] {
  const { user, manager } = c;
  const hr = can(user, "manageHr");
  return [
    manager && item("/my-team", "management.myTeam"),
    (hr || manager) && item("/people/skills", "development.title"),
    (hr || manager) && item("/people/evidence", "nav.reviewEvidence"),
    hr && item("/admin/teams#rules", "nav.rules"),
    hr && item("/admin/compliance", "nav.compliance"),
    hr ? item("/admin/reports", "reports.title") : manager && !can(user, "teach") && item("/reports", "reports.title"),
    hr && !can(user, "manageOrg") && item("/admin/people#employment", "admin.sections.employment"),
  ];
}

/** A part of the administration, with its topics (ADMIN_SECTIONS) as entries to unfold under it; a single topic is the entry itself. */
const adminItem = (c: NavContext, part: AdminPart, only?: readonly string[]): NavItem | false =>
  adminEntry(c.user, part, c.scope, only);

/** Running the organisation: administrators. */
const manageItems = (c: NavContext): Entry[] => [
  adminItem(c, "people"),
  adminItem(c, "learners"),
  adminItem(c, "teams", ["teams"]),
  adminItem(c, "organisation"),
  adminItem(c, "signin"),
  adminItem(c, "integrations"),
  adminItem(c, "security"),
  item("/admin/retention", "retention.title", undefined, {
    children: RETENTION_PARTS.map((p) => ({ href: `/admin/retention#${p}`, label: `retention.${p}` as const })),
  }),
  // Listed even while switched off: the page then says who switches it on.
  item("/admin/knowledge", "nav.knowledge", undefined, c.features?.knowledgeSources ? KNOWLEDGE_NAV : {}),
  item("/admin/materials", "nav.materialCatalog"),
  item("/admin/tickets", "nav.tickets"),
  item("/admin/analytics", "nav.insights"),
  // The organisation's deleted content waits there 60 days (ADR 0325).
  // Listed even while the platform hasn't allowed own lab images: the page then says who switches them on (ADR 0493 K5).
  item("/admin/lab-images", "nav.labImages"),
  item("/admin/trash", "trash.title"),
  // Reports about the organisation's content, decided here first (ADR 0332).
  item("/admin/reported-content", "notices.admin.title"),
];

/** Finances: accounting runs the organisation's money; those who learn on their own see what they bought. */
const financeItems = (c: NavContext, internal: boolean): Entry[] =>
  internal
    ? [
        adminItem(c, "plan"),
        adminItem(c, "sales"),
        item("/admin/mentoring", "nav.mentoringPrices"),
        !can(c.user, "manageOrg") && adminItem(c, "learners"),
      ]
    : [item("/purchases", "nav.purchases"), c.scope.mode === "saas" && item("/premium", "nav.premium")];

/** The main points and their pages, in the rail's order, before sorting. */
export function navSections(c: NavContext): NavSection[] {
  const { user, kind } = c;
  const internal = kind !== "account" && kind !== "learner";
  const sections: NavSection[] = [];
  const add = (key: SectionKey, items: Entry[]) => {
    const present = items.filter((i): i is NavItem => !!i);
    if (present.length) sections.push({ key, label: `nav.sections.${key}`, items: present });
  };
  add("start", startItems(internal));
  if (!internal || learns(user)) add("learn", learnItems(c));
  add(
    "exchange",
    exchangeItems(
      c,
      internal,
      sections.some((x) => x.key === "learn"),
    ),
  );
  if (internal && (can(user, "teach") || can(user, "mentor"))) add("teach", teachItems(c));
  if (internal) add("people", peopleItems(c));
  if (internal && can(user, "manageOrg")) add("manage", manageItems(c));
  if (!internal || can(user, "manageFinance")) add("finance", financeItems(c, internal));
  return sections;
}

/** Within a main point: its headings in order, its overview on top, the rest alphabetical, so a page is found without reading the whole list. */
const GROUP_ORDER: (MessageKey | undefined)[] = [undefined, L, TEACHING, MENTORING, TOOLS, PROGRESS];

/** The menu: its main points with their pages in reading order (by heading, overview first, then by name). */
export function buildSections(c: NavContext, t: (key: MessageKey) => string, locale: string): NavSection[] {
  const sections = navSections(c);
  for (const s of sections) {
    s.items = [...s.items].sort(
      (a, b) =>
        GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) ||
        Number(!!b.pin) - Number(!!a.pin) ||
        t(a.label).localeCompare(t(b.label), locale),
    );
  }
  return sections;
}

/** Which menu entries are open on a page: the page itself, or with a tab, the tab (or, without a hash, the page's first tab). */
export function openMatcher(
  sections: NavSection[],
  where: { pathname: string; hash: string },
  c: Pick<NavContext, "user" | "scope">,
) {
  const { pathname, hash } = where;
  const firstTab = (path: string) => {
    const part = path.startsWith("/admin/") ? adminPartOf(path.slice("/admin/".length)) : undefined;
    const topic = part && sectionsFor(c.user, part, c.scope)?.[0];
    if (topic) return `${path}#${topic}`;
    return sections
      .flatMap((s) => s.items.flatMap((i) => [i, ...(i.children ?? [])]))
      .find((i) => i.href.startsWith(`${path}#`))?.href;
  };
  return (href: string, exact = false) => {
    const [path, tab] = href.split("#") as [string, string | undefined];
    if (!tab) return pathname === path || (!exact && pathname.startsWith(`${path}/`));
    return pathname === path && (hash === tab || (!hash && firstTab(path) === href));
  };
}

/** Whether an entry or one of the pages under it is open. */
export const entryOpen = (n: NavItem, isOpen: (href: string, exact?: boolean) => boolean) =>
  isOpen(n.href, n.exact) || !!n.children?.some((ch) => isOpen(ch.href, ch.exact));

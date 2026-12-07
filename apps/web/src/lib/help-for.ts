/**
 * Which handbook page explains the open screen (ADR 0274): the header's "Help for this page" opens it.
 * Per address the learners' page and, where trainers or administrators see the screen differently,
 * theirs; the longest address that the path is or lies under wins. Every target is a "/help#…" string,
 * so apps/web/src/help/load.test.ts checks that its page exists.
 */
type Target = { learn?: string; teach?: string; manage?: string };

const PAGES: [prefix: string, target: Target][] = [
  // Learning
  ["/home", { learn: "/help#home" }],
  ["/my-courses", { learn: "/help#my-courses" }],
  ["/courses", { learn: "/help#course" }],
  ["/learning", { learn: "/help#my-learning" }],
  ["/learn", { learn: "/help#lesson" }],
  ["/insights", { learn: "/help#my-insights" }],
  ["/mentor/memory", { learn: "/help#companion-memory" }],
  ["/planner", { learn: "/help#planner-flashcards" }],
  ["/flashcards", { learn: "/help#planner-flashcards" }],
  ["/notes", { learn: "/help#notes" }],
  ["/trash", { learn: "/help#trash" }],
  ["/downloads", { learn: "/help#downloads" }],
  ["/my-documents", { learn: "/help#own-documents" }],
  ["/premium", { learn: "/help#pro" }],
  ["/purchases", { learn: "/help#purchases" }],
  ["/certificates", { learn: "/help#certificates" }],
  ["/development", { learn: "/help#my-skills" }],
  ["/evidence", { learn: "/help#my-evidence" }],
  ["/my-classes", { learn: "/help#my-classes" }],
  ["/lab", { learn: "/help#lab" }],
  ["/search", { learn: "/help#search" }],
  ["/hubs", { learn: "/help#groups" }],
  ["/community", { learn: "/help#exchange" }],
  ["/creative", { learn: "/help#creative-space", teach: "/help#creative-rooms" }],
  ["/inbox", { learn: "/help#inbox", teach: "/help#trainer-inbox" }],
  ["/live", { learn: "/help#live", teach: "/help#live-plan" }],
  ["/mentoring", { learn: "/help#mentoring", teach: "/help#mentoring-mentor" }],
  ["/account", { learn: "/help#account" }],
  ["/tickets", { learn: "/help#tickets" }],
  ["/help/tickets", { learn: "/help#tickets" }],
  ["/help/reports", { learn: "/help#reporting-content" }],
  // Teaching
  ["/author", { teach: "/help#courses" }],
  ["/classes", { teach: "/help#classes" }],
  ["/students", { teach: "/help#learner-profile" }],
  ["/course-studio", { teach: "/help#course-studio" }],
  ["/material-kits", { teach: "/help#material-kits" }],
  ["/knowledge-uploads", { teach: "/help#upload-files", manage: "/help#knowledge-uploads" }],
  ["/evaluations", { teach: "/help#evaluations" }],
  ["/analytics", { teach: "/help#insights" }],
  ["/presentations", { teach: "/help#presentations" }],
  ["/presentations/", { teach: "/help#presentation-editor" }],
  ["/studio", { teach: "/help#recordings" }],
  ["/translate", { teach: "/help#translate" }],
  ["/whiteboard", { teach: "/help#whiteboard" }],
  ["/diagrams", { teach: "/help#diagrams" }],
  // Managing
  ["/admin/organisation", { manage: "/help#organisation" }],
  ["/admin/people", { manage: "/help#people" }],
  ["/admin/trash", { manage: "/help#organisation-trash" }],
  ["/admin/lab-images", { manage: "/help#lab-images" }],
  ["/admin/reported-content", { manage: "/help#reported-content" }],
  ["/admin/sign-in", { manage: "/help#company-sign-in" }],
  ["/admin/security", { manage: "/help#security" }],
  ["/admin/integrations", { manage: "/help#integrations" }],
  ["/admin/sales", { manage: "/help#sales" }],
  ["/admin/plan", { manage: "/help#organisation-plan" }],
  ["/admin/teams", { manage: "/help#teams" }],
  ["/admin/compliance", { manage: "/help#mandatory-trainings" }],
  ["/compliance", { manage: "/help#mandatory-trainings" }],
  ["/admin/reports", { manage: "/help#training-reports" }],
  ["/reports", { manage: "/help#training-reports" }],
  ["/admin/learners", { manage: "/help#learners" }],
  ["/admin/analytics", { manage: "/help#admin-insights" }],
  ["/admin/retention", { manage: "/help#retention" }],
  ["/admin/knowledge", { manage: "/help#knowledge-sources" }],
  ["/admin/materials", { manage: "/help#material-catalog" }],
  ["/admin/mentoring", { manage: "/help#mentoring-packages" }],
  ["/admin/tickets", { manage: "/help#tickets-handle" }],
  ["/my-team", { manage: "/help#my-team" }],
  ["/people/skills", { manage: "/help#skill-development" }],
  ["/people/evidence", { manage: "/help#external-evidence" }],
];

/**
 * Screens whose tabs (the address's #part, see components/tabs.tsx) have a page or a part of a page of
 * their own: Integrations → Teams, Slack & calendar opens the Teams guide, not the overview. "" is the
 * tab shown when the address names none. A prefix ending in "/" is a screen under it (/author/<course>).
 * "/help#<page>/<part>" opens a page at one of its headings. A sub-tab (#profile/branding) has its own
 * entry or takes its tab's.
 */
const TABS: [prefix: string, byTab: Record<string, Target>][] = [
  [
    "/admin/integrations",
    {
      "": { manage: "/help#integrations/ai" },
      ai: { manage: "/help#integrations/ai" },
      "ai/functions": { manage: "/help#ai-functions/switches" },
      "ai/providers": { manage: "/help#integrations/ai-providers-and-tasks-the-overview" },
      "ai/live": { manage: "/help#integrations/approval-of-the-live-providers" },
      "ai/likeness": { manage: "/help#integrations/consent-of-the-people-shown" },
      hr: { manage: "/help#hr-systems" },
      chat: { manage: "/help#msteams" },
      developers: { manage: "/help#integrations/ai-assistants-mcp" },
    },
  ],
  [
    "/admin/organisation",
    {
      // Without a topic in the address the page shows the profile.
      "": { manage: "/help#organisation/profile" },
      profile: { manage: "/help#organisation/profile" },
      "profile/general": { manage: "/help#organisation/general" },
      "profile/page": { manage: "/help#organisation/public-page" },
      "profile/legal": { manage: "/help#organisation/legal-texts" },
      "profile/branding": { manage: "/help#organisation/portal-look" },
      "profile/domain": { manage: "/help#organisation/own-domain" },
      "profile/minors": { manage: "/help#organisation/minors" },
      contracts: { manage: "/help#contracts" },
      certificate: { manage: "/help#organisation/certificate-template" },
      courses: { manage: "/help#organisation/courses-on-request" },
      mascot: { manage: "/help#organisation-mascot" },
    },
  ],
  ["/admin/security", { agents: { manage: "/help#ai-agents" } }],
  ["/admin/people", { employment: { manage: "/help#my-team" } }],
  [
    "/admin/knowledge",
    {
      "": { manage: "/help#knowledge-sources" },
      connectors: { manage: "/help#knowledge-connectors" },
      sources: { manage: "/help#knowledge-add-source" },
      uploads: { manage: "/help#knowledge-uploads" },
      documents: { manage: "/help#knowledge-documents" },
      review: { manage: "/help#knowledge-review" },
      topics: { manage: "/help#knowledge-topics" },
      access: { manage: "/help#knowledge-access" },
      privacy: { manage: "/help#knowledge-privacy" },
    },
  ],
  ["/admin/teams", { rules: { manage: "/help#mandatory-trainings" } }],
  [
    "/admin/sales",
    {
      payments: { manage: "/help#payments" },
      vouchers: { manage: "/help#vouchers" },
      offers: { manage: "/help#course-offers" },
    },
  ],
  ["/studio", { edit: { teach: "/help#video-editor" }, avatars: { teach: "/help#avatars" } }],
  [
    "/author/",
    {
      "": { teach: "/help#course-overview" },
      overview: { teach: "/help#course-overview" },
      settings: { teach: "/help#course-settings" },
      content: { teach: "/help#course-content" },
    },
  ],
  ["/analytics/", { ratings: { teach: "/help#ratings" } }],
  ["/classes/", { lab: { teach: "/help#coding-tasks" } }],
  [
    "/account",
    {
      profile: { learn: "/help#account/profile" },
      notifications: { learn: "/help#account/notifications--calendar" },
      voice: { learn: "/help#account/language--voice" },
      security: { learn: "/help#account/sign-in--security" },
      devices: { learn: "/help#account/my-devices" },
      assistants: { learn: "/help#assistants" },
      data: { learn: "/help#account/my-data" },
      contracts: { learn: "/help#account/contracts" },
    },
  ],
];

const under = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`);

/**
 * The open topic of an administration page with its open tab, from the address's hash (without "#"): `profile/page`
 * when the address says so, `profile/page` too for a tab that stands alone (`page`, chosen before the topic was in
 * the address), else the topic. A page without topics (`section` "") takes the hash as it is.
 */
export function topicTab(section: string, address: string): string {
  const top = address.split("/")[0];
  if (!section || top === section) return address || section;
  return address && !address.includes("/") ? `${section}/${address}` : section;
}

/**
 * A sub-tab chosen while the address named no tab yet stands alone (#branding, components/tabs.tsx
 * useSubTab): the one entry "<tab>/branding" of the screen, if there is exactly one.
 */
function alone(tabs: Record<string, Target>, tab: string): Target | undefined {
  if (!tab || tab.includes("/")) return undefined;
  const found = Object.keys(tabs).filter((k) => k.endsWith(`/${tab}`));
  return found.length === 1 ? tabs[found[0]!] : undefined;
}

/**
 * The help page for a screen, for someone who teaches and/or manages: their own handbook's page where
 * the screen has one for them, else the learners'; never a page of a handbook they don't have. `hash` is the
 * whole hash of the address, the open tab and its sub-tab (#profile/page): a sub-tab or tab with a page of its own
 * goes there, else its tab's. Null where no page explains the screen.
 */
export function helpFor(pathname: string, roles: { teaches: boolean; manages: boolean }, hash = ""): string | null {
  // Only pages of handbooks the help page shows the person: no button rather than a page
  // the help can't open.
  const pick = (t: Target) => (roles.manages && t.manage) || (roles.teaches && t.teach) || t.learn || null;
  const tab = hash.replace(/^#/, "");
  const tabs = TABS.filter(([p]) => under(pathname, p)).sort((a, b) => b[0].length - a[0].length)[0]?.[1];
  // A sub-tab (#ai/providers) without a page of its own takes its tab's (#ai).
  const byTab = tabs && (tabs[tab] ?? tabs[tab.split("/")[0]!] ?? alone(tabs, tab) ?? (tab ? undefined : tabs[""]));
  const fromTab = byTab && pick(byTab);
  if (fromTab) return fromTab;
  const match = PAGES.filter(([p]) => under(pathname, p)).sort((a, b) => b[0].length - a[0].length)[0];
  if (!match) return null;
  // A course's statistics are their own page; the list of courses is "Insights".
  if (pathname.startsWith("/analytics/") && roles.teaches) return "/help#course-insights";
  return pick(match[1]);
}

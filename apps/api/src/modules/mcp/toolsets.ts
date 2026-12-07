import type { Role } from "@academy/contracts";
import type { ToolSpec } from "./tools.js";

/**
 * Toolsets (ADR 0175): the tools grouped like the portal's menu areas, so an assistant lists the
 * few dozen it needs instead of every tool the person may use. Tools outside the listed toolsets
 * stay reachable through `search_tools` and `call_tool`.
 */
export const TOOLSETS = ["learn", "teach", "creative", "exchange", "people", "manage", "finance"] as const;
export type Toolset = (typeof TOOLSETS)[number];

export const TOOLSET_TITLES: Record<Toolset, string> = {
  learn: "Learning: my courses, plan, companion, Pro, lab, progress, certificates",
  teach: "Teaching: courses, lessons, classes, programmes, exams, presentations, videos, live sessions",
  creative: "Creative Space: rooms, canvases, boards, projects, submissions and feedback",
  exchange: "Exchange: mentoring, community board, messages, groups, support tickets",
  people: "People: teams, reporting lines, skills, evidence, mandatory trainings and reports",
  manage: "Administration: organisation, sign-in, integrations, knowledge, AI, branding, retention",
  finance: "Finances: plan and usage, payments, vouchers, learner bookings",
};

const ADMIN_FINANCE = new Set(["plan", "payments", "vouchers", "learners", "orders", "mentoring-packages"]);
const ADMIN_PEOPLE = new Set([
  "users",
  "teams",
  "employment",
  "managers",
  "skills",
  "job-profiles",
  "hr",
  "requirements",
  "reports",
  "evidence",
  "staff-estimate",
]);
/** The organisation's course studio: trainers make its courses there. */
const ADMIN_TEACH = new Set(["kit-orders", "kits", "courses"]);

/** First path segment after /v1 → toolset. Admin routes go by their second segment. */
const BY_SEGMENT: Record<string, Toolset> = {
  me: "learn",
  pro: "learn",
  companion: "learn",
  mentor: "learn",
  premium: "learn",
  "lab-projects": "learn",
  "lab-environments": "learn",
  "git-repos": "learn",
  badges: "learn",
  certificates: "learn",
  notes: "learn",
  search: "learn",
  payments: "learn",
  xapi: "learn",
  topics: "learn",
  "course-access": "learn",
  calendar: "learn",
  notifications: "learn",
  labs: "learn",
  "lab-runs": "learn",
  diagnostics: "learn",
  "course-offers": "learn",
  legal: "learn",
  source: "learn",
  pricing: "learn",
  orgs: "learn",
  courses: "teach",
  modules: "teach",
  "branch-points": "teach",
  "learning-objects": "teach",
  "lesson-revisions": "teach",
  classes: "teach",
  programs: "teach",
  "question-banks": "teach",
  assignments: "teach",
  "lab-tasks": "teach",
  "lab-submissions": "teach",
  "lab-submission-comments": "teach",
  presentations: "teach",
  "slide-designs": "teach",
  diagrams: "teach",
  "ai-video": "teach",
  videos: "teach",
  "live-sessions": "teach",
  "live-tutor": "teach",
  whiteboards: "teach",
  "collab-docs": "teach",
  translate: "teach",
  images: "teach",
  cmi5: "teach",
  "certificate-templates": "teach",
  evaluations: "teach",
  analytics: "teach",
  students: "teach",
  "learning-model": "teach",
  "live-questions": "teach",
  "live-resources": "teach",
  "live-series": "teach",
  teaching: "teach",
  "presenter-sessions": "teach",
  submissions: "teach",
  creative: "creative",
  kits: "creative",
  "material-catalog": "creative",
  "material-pictures": "creative",
  mentoring: "exchange",
  mentors: "exchange",
  bookings: "exchange",
  community: "exchange",
  inbox: "exchange",
  "platform-messages": "exchange",
  "content-notices": "exchange",
  tickets: "exchange",
  "ticket-replies": "exchange",
  hubs: "exchange",
  users: "people",
  teams: "people",
  rules: "people",
  "my-team": "people",
  people: "people",
  skills: "people",
  "skill-development": "people",
  "external-trainings": "people",
  reports: "people",
  compliance: "people",
  hr: "people",
  "job-profiles": "people",
  knowledge: "manage",
  integrations: "manage",
  organisation: "manage",
  "integration-api": "manage",
  "learning-standards": "manage",
  public: "learn",
};

/** The toolset of a route path, or null when no toolset claims it (a test keeps that list empty). */
export function toolsetOf(path: string): Toolset | null {
  const [, , first, second] = path.split("/");
  if (first === "admin") {
    if (!second) return "manage";
    return ADMIN_FINANCE.has(second)
      ? "finance"
      : ADMIN_PEOPLE.has(second)
        ? "people"
        : ADMIN_TEACH.has(second)
          ? "teach"
          : "manage";
  }
  return (first && BY_SEGMENT[first]) || null;
}

/** What a token lists when the client names no toolsets: the areas the person's roles work in. */
export function defaultToolsets(roles: readonly Role[]): Toolset[] {
  const sets = new Set<Toolset>(["learn", "creative", "exchange"]);
  if (roles.some((r) => r === "trainer" || r === "mentor"))
    ["teach", "creative"].forEach((s) => sets.add(s as Toolset));
  if (roles.some((r) => r === "org_admin" || r === "global_admin"))
    ["teach", "creative", "people", "manage", "finance"].forEach((s) => sets.add(s as Toolset));
  if (roles.includes("hr")) sets.add("people");
  if (roles.includes("accounting")) sets.add("finance");
  return TOOLSETS.filter((s) => sets.has(s));
}

/** `?toolsets=learn,teach` or `all` on the MCP address; unknown names are ignored. */
export function parseToolsets(value: unknown): Toolset[] | null {
  if (typeof value !== "string" || !value.trim()) return null;
  if (value.trim() === "all") return [...TOOLSETS];
  const wanted = new Set(value.split(",").map((s) => s.trim()));
  const sets = TOOLSETS.filter((s) => wanted.has(s));
  return sets.length ? sets : null;
}

/** By the route's area; a tool everyone may use (reading courses, one's own team) counts as learning. */
export function toolsetOfTool(tool: ToolSpec): Toolset {
  const area = tool.local ? "learn" : (toolsetOf(tool.path) ?? "manage");
  const forEveryone = (typeof tool.permission === "string" ? [tool.permission] : tool.permission).includes("learn");
  return forEveryone && (area === "teach" || area === "people" || area === "manage" || area === "finance")
    ? "learn"
    : area;
}

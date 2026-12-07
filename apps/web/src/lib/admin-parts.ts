import { useMemo } from "react";
import { can, type OperationMode, type Permission, type RoleHolder } from "@academy/contracts";
import type { MessageKey } from "@/lib/i18n";
import { useInternalAudience, usePastSales } from "@/lib/organisation-audience";
import { useOperator } from "@/lib/portal";

/** The parts of the administration and their addresses; small, so the menu can use it without the panels. */
export const ADMIN_PARTS = [
  "people",
  "learners",
  "teams",
  "organisation",
  "signin",
  "plan",
  "sales",
  "integrations",
  "security",
] as const;
export type AdminPart = (typeof ADMIN_PARTS)[number];

/** Each part's address under /admin ("sign-in" reads better than the key). */
export const ADMIN_SLUG: Record<AdminPart, string> = {
  people: "people",
  learners: "learners",
  teams: "teams",
  organisation: "organisation",
  signin: "sign-in",
  plan: "plan",
  sales: "sales",
  integrations: "integrations",
  security: "security",
};
export const adminHref = (part: AdminPart) => `/admin/${ADMIN_SLUG[part]}`;

/**
 * The topics of the longer parts, each on its own (/admin/integrations#hr) and listed under the part in
 * the menu, instead of one long page. The first is shown when the address names none.
 */
export const ADMIN_SECTIONS: Partial<Record<AdminPart, readonly string[]>> = {
  people: ["staff", "employment"],
  teams: ["teams", "rules"],
  organisation: ["profile", "contracts", "certificate", "courses", "mascot"],
  sales: ["sales", "payments", "vouchers", "offers"],
  integrations: ["ai", "hr", "chat", "developers"],
  security: ["log", "keys", "agents"],
};
/** The part an address names; the old tab keys (#signin) count too. */
export const adminPartOf = (slug: string) => ADMIN_PARTS.find((p) => ADMIN_SLUG[p] === slug || p === slug);

/** The topic whose panel reads an old address's query flag, when the address names no topic. */
const TOPIC_OF_FLAG: Record<string, string> = { slack: "chat/slack", hr: "hr" };

/**
 * Where an old address of the one-page administration goes now, keeping everything after the part:
 * "/admin#integrations/chat/slack" → "/admin/integrations#chat/slack", "/admin?tab=integrations&slack=ok"
 * → "/admin/integrations?slack=ok#chat/slack", "/admin#chat" → the part that has the topic. The other
 * query flags (sso_test, slack, hr) stay for the panel that reads them. Nothing named: people.
 */
export function adminTarget(search: string, hash: string): string {
  const query = new URLSearchParams(search);
  const tab = query.get("tab");
  query.delete("tab");
  const [first = "", ...rest] = hash.replace(/^#/, "").split("/");
  let part = adminPartOf(first);
  let topic = rest.join("/");
  if (!part && first) {
    // A topic alone ("#chat/slack"): the part it belongs to.
    part = ADMIN_PARTS.find((p) => ADMIN_SECTIONS[p]?.includes(first));
    if (part) topic = [first, ...rest].join("/");
  }
  if (!part && tab) part = adminPartOf(tab);
  if (part && !topic) topic = [...query.keys()].map((k) => TOPIC_OF_FLAG[k]).find(Boolean) ?? "";
  const flags = query.toString();
  return `${adminHref(part ?? "people")}${flags ? `?${flags}` : ""}${topic ? `#${topic}` : ""}`;
}

/**
 * Who opens each part (ADR 0135): administrators run the organisation, accounting its plan and
 * sales, HR the trainings teams require; employment data is for administrators and HR alike.
 */
const PART_PERMISSIONS: Record<AdminPart, readonly Permission[]> = {
  people: ["manageOrg", "manageHr"],
  learners: ["manageOrg", "manageFinance"],
  teams: ["manageOrg", "manageHr"],
  organisation: ["manageOrg"],
  signin: ["manageOrg"],
  plan: ["manageFinance"],
  sales: ["manageFinance"],
  integrations: ["manageOrg"],
  security: ["manageOrg"],
};
const SECTION_PERMISSIONS: Partial<Record<string, readonly Permission[]>> = {
  courses: ["manageOrg"],
  staff: ["manageOrg"],
  employment: ["manageOrg", "manageHr"],
  teams: ["manageOrg"],
  rules: ["manageHr"],
};
const allowed = (who: RoleHolder | null | undefined, needs: readonly Permission[] | undefined) =>
  !needs || needs.some((p) => can(who, p));
/** Whether someone opens a part of the administration (at least one of its topics). */
export const opensPart = (who: RoleHolder | null | undefined, part: AdminPart) =>
  allowed(who, PART_PERMISSIONS[part]) &&
  (ADMIN_SECTIONS[part]?.some((x) => allowed(who, SECTION_PERMISSIONS[x])) ?? true);
/**
 * Topics a single instance has no use for (ADR 0269): the operator and its organisation are one
 * company, without contracts, and its mascot is the operator's, set in the console (ADR 0370).
 */
const NOT_IN_SINGLE = new Set(["contracts", "mascot"]);
/** Topics only an organisation with outside participants has (ADR 0485): it sells, an internal one doesn't. */
const OUTSIDE_ONLY = new Set(["payments", "vouchers", "offers"]);
/** How the platform runs, and whether the organisation serves only its own people (ADR 0485). */
export interface AdminScope {
  mode: OperationMode;
  internal: boolean;
  /** An internal organisation that sold before: its orders stay listed, as "Earlier sales" (ADR 0485). */
  pastSales?: boolean;
}
/** The topics of a part someone opens, in this way of running the platform and for this organisation. */
export const sectionsFor = (
  who: RoleHolder | null | undefined,
  part: AdminPart,
  scope: OperationMode | AdminScope = "saas",
) => {
  const { mode, internal, pastSales = false } = typeof scope === "string" ? { mode: scope, internal: false } : scope;
  return ADMIN_SECTIONS[part]?.filter(
    (x) =>
      allowed(who, SECTION_PERMISSIONS[x]) &&
      !(mode === "single" && NOT_IN_SINGLE.has(x)) &&
      !(internal && OUTSIDE_ONLY.has(x)) &&
      !(internal && x === "sales" && !pastSales),
  );
};

/** How the platform runs and whom the organisation serves: what the administration's menu offers. */
export function useAdminScope(): AdminScope {
  const { mode } = useOperator();
  const internal = useInternalAudience();
  const pastSales = usePastSales();
  return useMemo(() => ({ mode, internal, pastSales }), [mode, internal, pastSales]);
}

/** A part's name in the menu and on its page: an internal organisation's sales are its earlier ones. */
export const partLabel = (part: AdminPart, scope: AdminScope) =>
  part === "sales" && scope.internal ? ("admin.tabs.pastSales" as const) : (`admin.tabs.${part}` as const);
/** The line under a part's heading, the same way. */
export const partIntro = (part: AdminPart, scope: AdminScope) =>
  part === "sales" && scope.internal ? ("admin.pages.pastSales" as const) : (`admin.pages.${part}` as const);

/**
 * Why someone doesn't see a part's page: not their roles, or (ADR 0485) an internal organisation's
 * sales without earlier ones, where no topic is left. Null when the page shows.
 */
export const closedBecause = (who: RoleHolder | null | undefined, part: AdminPart, topics?: readonly string[]) =>
  !opensPart(who, part)
    ? ("admin.notForYourRoles" as const)
    : topics?.length === 0
      ? ("admin.sales.internalOnly" as const)
      : null;

type Entry = { href: string; label: MessageKey };
/**
 * A part's entry in the menu, with its topics as entries to unfold under it; a single topic is the
 * entry itself. No entry when no topic is left (an internal organisation's sales without earlier ones).
 */
export function adminEntry(
  who: RoleHolder | null | undefined,
  part: AdminPart,
  scope: AdminScope,
  only?: readonly string[],
): (Entry & { children?: Entry[] }) | false {
  const topics = sectionsFor(who, part, scope)?.filter((x) => !only || only.includes(x));
  if (topics?.length === 0) return false;
  const label = partLabel(part, scope);
  if (topics?.length === 1 && ADMIN_SECTIONS[part]!.length > 1)
    return { href: `${adminHref(part)}#${topics[0]}`, label };
  const child = (x: string): Entry => ({ href: `${adminHref(part)}#${x}`, label: `admin.sections.${x}` as MessageKey });
  return { href: adminHref(part), label, ...(topics && topics.length > 1 ? { children: topics.map(child) } : {}) };
}

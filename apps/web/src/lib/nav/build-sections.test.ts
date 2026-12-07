import { describe, expect, it } from "vitest";
import type { AuthResponse, MyFeatures } from "@academy/contracts";
import { buildSections, openMatcher, type NavContext } from "./build-sections";

const ctx = (kind: AuthResponse["kind"], roles: string[], extra: Partial<NavContext> = {}): NavContext => ({
  user: { id: "u", name: "N", email: "n@example.org", roles } as unknown as AuthResponse["user"],
  kind,
  scope: { mode: "saas", internal: false },
  features: null,
  manager: false,
  creative: false,
  ...extra,
});
/** The menu with its labels as text, so the order follows the message keys. */
const menu = (c: NavContext) => buildSections(c, (k) => k, "en");
const keys = (c: NavContext) => menu(c).map((s) => s.key);
const hrefs = (c: NavContext, key: string) =>
  menu(c)
    .find((s) => s.key === key)
    ?.items.map((i) => i.href) ?? [];

describe("the menu each kind of person sees", () => {
  it("gives an account without an organisation its learning, the exchange and its purchases", () => {
    const c = ctx("account", ["student"]);
    expect(keys(c)).toEqual(["start", "learn", "exchange", "finance"]);
    expect(hrefs(c, "start")).toEqual(["/learning"]);
    expect(hrefs(c, "learn")).toContain("/planner");
    expect(hrefs(c, "learn")).not.toContain("/my-classes");
    expect(hrefs(c, "finance")).toEqual(["/premium", "/purchases"]);
  });

  it("leaves the Pro tools and Pro itself out of a single instance", () => {
    const c = ctx("account", ["student"], { scope: { mode: "single", internal: false } });
    expect(hrefs(c, "learn")).not.toContain("/planner");
    expect(hrefs(c, "finance")).toEqual(["/purchases"]);
  });

  it("gives a student of an organisation the overview, learning and exchange, nothing to run", () => {
    const c = ctx("organisation", ["student"]);
    expect(keys(c)).toEqual(["start", "learn", "exchange"]);
    expect(hrefs(c, "start")).toEqual(["/home"]);
    expect(hrefs(c, "learn")).toEqual(expect.arrayContaining(["/my-courses", "/my-classes", "/development"]));
    expect(hrefs(c, "exchange")).toEqual(["/community", "/hubs", "/inbox"]);
  });

  it("gives trainers their teaching and tools, and the studio's tabs", () => {
    const c = ctx("organisation", ["trainer"]);
    expect(keys(c)).toContain("teach");
    const teach = menu(c).find((s) => s.key === "teach")!;
    expect(teach.items.map((i) => i.href)).toEqual(
      expect.arrayContaining(["/author", "/classes", "/analytics", "/reports"]),
    );
    expect(teach.items.find((i) => i.href === "/studio")?.children).toHaveLength(3);
    // Trainers bring material into the knowledge only where the organisation has it.
    expect(teach.items.map((i) => i.href)).not.toContain("/knowledge-uploads");
    const withKnowledge = ctx("organisation", ["trainer"], { features: { companyKnowledge: true } as MyFeatures });
    expect(hrefs(withKnowledge, "teach")).toContain("/knowledge-uploads");
  });

  it("gives administrators the organisation to run but no teaching", () => {
    const c = ctx("organisation", ["org_admin"]);
    expect(keys(c)).toContain("manage");
    expect(keys(c)).not.toContain("teach");
    expect(keys(c)).not.toContain("learn");
    expect(hrefs(c, "manage")).toEqual(
      expect.arrayContaining(["/admin/retention", "/admin/knowledge", "/admin/trash"]),
    );
  });

  it("gives HR people development and line managers their team", () => {
    expect(hrefs(ctx("organisation", ["hr"]), "people")).toEqual(
      expect.arrayContaining(["/people/skills", "/admin/teams#rules", "/admin/reports", "/admin/people#employment"]),
    );
    expect(hrefs(ctx("organisation", ["student"], { manager: true }), "people")).toEqual(
      expect.arrayContaining(["/my-team", "/people/skills", "/reports"]),
    );
  });

  it("puts Creative Space under learning, or in the exchange for those who don't learn", () => {
    expect(hrefs(ctx("organisation", ["student"], { creative: true }), "learn")).toContain("/creative");
    expect(hrefs(ctx("organisation", ["org_admin"], { creative: true }), "exchange")).toContain("/creative");
  });

  it("orders a main point by heading, then by name", () => {
    const learn = menu(ctx("organisation", ["student"])).find((s) => s.key === "learn")!;
    const groups = learn.items.map((i) => i.group);
    expect(groups.indexOf("nav.headings.tools")).toBeGreaterThan(groups.lastIndexOf("nav.headings.learning"));
    const learning = learn.items.filter((i) => i.group === "nav.headings.learning").map((i) => i.label);
    expect(learning).toEqual([...learning].sort((a, b) => a.localeCompare(b, "en")));
  });
});

describe("which entry is open", () => {
  it("opens a page and the pages under it, and a tab only with its hash", () => {
    const c = ctx("organisation", ["trainer"]);
    const sections = menu(c);
    const at = (pathname: string, hash = "") => openMatcher(sections, { pathname, hash }, c);
    expect(at("/classes/12")("/classes")).toBe(true);
    expect(at("/classes/12")("/classes", true)).toBe(false);
    expect(at("/studio", "edit")("/studio#edit")).toBe(true);
    expect(at("/studio", "edit")("/studio#recordings")).toBe(false);
    // Without a hash the page's first tab is the open one.
    expect(at("/studio")("/studio#recordings")).toBe(true);
  });
});

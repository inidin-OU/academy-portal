import { describe, expect, it } from "vitest";
import { liveVisibilities } from "@academy/contracts";
import { adminTarget, partLabel, sectionsFor } from "./admin-parts";
import { liveVisibilityOptions } from "./organisation-audience";

const admin = { roles: ["global_admin"] as const };

describe("what an internal organisation is offered (ADR 0485)", () => {
  it("keeps Sales only as its earlier sales, and only while there are any", () => {
    expect(sectionsFor(admin, "sales", { mode: "saas", internal: false })).toEqual([
      "sales",
      "payments",
      "vouchers",
      "offers",
    ]);
    // Internal, never sold: no topic left, so neither the menu nor the page has Sales.
    expect(sectionsFor(admin, "sales", { mode: "saas", internal: true })).toEqual([]);
    expect(sectionsFor(admin, "sales", { mode: "saas", internal: true, pastSales: false })).toEqual([]);
    // Internal after selling: the orders stay, with refunds and invoices; nothing to set up a sale.
    expect(sectionsFor(admin, "sales", { mode: "saas", internal: true, pastSales: true })).toEqual(["sales"]);
    expect(partLabel("sales", { mode: "saas", internal: true, pastSales: true })).toBe("admin.tabs.pastSales");
    expect(partLabel("sales", { mode: "saas", internal: false })).toBe("admin.tabs.sales");
    expect(partLabel("plan", { mode: "saas", internal: true })).toBe("admin.tabs.plan");
  });

  it("offers no public live session to an internal organisation, but keeps one that is public already", () => {
    expect(liveVisibilityOptions(false, liveVisibilities, "internal")).toEqual(["internal", "public", "invite"]);
    expect(liveVisibilityOptions(true, liveVisibilities, "internal")).toEqual(["internal", "invite"]);
    expect(liveVisibilityOptions(true, liveVisibilities, "invite")).toEqual(["internal", "invite"]);
    expect(liveVisibilityOptions(true, liveVisibilities, "public")).toEqual(["internal", "public", "invite"]);
  });
});

describe("old addresses of the one-page administration", () => {
  it("keep their topic and the flags their panel reads", () => {
    expect(adminTarget("", "#integrations/chat/slack")).toBe("/admin/integrations#chat/slack");
    expect(adminTarget("", "#signin")).toBe("/admin/sign-in");
    expect(adminTarget("?sso_test=ok", "#signin")).toBe("/admin/sign-in?sso_test=ok");
    expect(adminTarget("?tab=integrations&slack=connected", "")).toBe("/admin/integrations?slack=connected#chat/slack");
    expect(adminTarget("?tab=integrations&hr=connected", "")).toBe("/admin/integrations?hr=connected#hr");
  });
  it("find the part of a topic named alone, and start with people otherwise", () => {
    expect(adminTarget("", "#chat/slack")).toBe("/admin/integrations#chat/slack");
    expect(adminTarget("", "")).toBe("/admin/people");
    expect(adminTarget("", "#nothing-like-this")).toBe("/admin/people");
  });
});

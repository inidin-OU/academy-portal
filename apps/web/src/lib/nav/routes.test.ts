import { describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { guardRedirect, homeOf, learnsOnly } from "./routes";

/** A session of the kind with these roles; only what the guard reads. */
const session = (kind: AuthResponse["kind"], roles: string[]) =>
  ({ kind, token: "t", user: { id: "u", name: "N", email: "n@example.org", roles } }) as unknown as AuthResponse;

describe("where the frame sends a session from a page that isn't for it", () => {
  it("keeps an account without an organisation on its own pages", () => {
    const s = session("account", ["student"]);
    expect(guardRedirect(s, "/learning")).toBeNull();
    expect(guardRedirect(s, "/help/tickets")).toBeNull();
    expect(guardRedirect(s, "/home")).toBe("/learning");
    expect(guardRedirect(s, "/admin/people")).toBe("/learning");
  });

  it("keeps a learner from the catalog off staff and internal pages", () => {
    const s = session("learner", ["student"]);
    expect(guardRedirect(s, "/author")).toBe("/learning");
    expect(guardRedirect(s, "/hubs")).toBe("/learning");
    expect(guardRedirect(s, "/my-classes")).toBeNull();
  });

  it("sends people who only learn home from staff pages", () => {
    const s = session("organisation", ["student"]);
    expect(learnsOnly(s.user)).toBe(true);
    expect(guardRedirect(s, "/classes")).toBe("/home");
    expect(guardRedirect(s, "/admin")).toBe("/home");
    expect(guardRedirect(s, "/community")).toBeNull();
  });

  it("opens each role's area and no other", () => {
    const trainer = session("organisation", ["trainer"]);
    expect(guardRedirect(trainer, "/author")).toBeNull();
    expect(guardRedirect(trainer, "/analytics")).toBeNull();
    expect(guardRedirect(trainer, "/admin/people")).toBe("/home");
    const admin = session("organisation", ["org_admin"]);
    expect(guardRedirect(admin, "/admin/people")).toBeNull();
    expect(guardRedirect(admin, "/author")).toBe("/home");
  });

  it("lets nothing happen before a session is known", () => {
    expect(guardRedirect(null, "/admin")).toBeNull();
  });
});

describe("where a session starts", () => {
  it("is My learning without an organisation or as a learner, else the overview", () => {
    expect(homeOf(session("account", ["student"]))).toBe("/learning");
    expect(homeOf(session("learner", ["student"]))).toBe("/learning");
    expect(homeOf(session("organisation", ["trainer"]))).toBe("/home");
  });
});

import { describe, expect, it } from "vitest";
import { organisationLegalPageUrl, websiteOfPortal } from "@academy/contracts";
import { orgLegalHref, publishedLegal, websiteProfileHref } from "./organisation-legal";

const SITE = "https://academy.example";
const owner = { slug: "acme ltd", listed: true };

describe("an organisation's legal texts (ADR 0250, ADR 0314, ADR 0350)", () => {
  it("open at the organisation's address or at Termly, never framed in the portal", () => {
    expect(orgLegalHref(owner, "sales", { url: "https://example.org/agb" }, SITE)).toBe("https://example.org/agb");
    expect(orgLegalHref(owner, "privacy", { termlyId: "86356b29-8673-421b-99d7-cef14e362cd0" }, SITE)).toBe(
      "https://app.termly.io/policy-viewer/policy.html?policyUUID=86356b29-8673-421b-99d7-cef14e362cd0",
    );
  });

  it("open an own text on the website profile while the organisation is listed there, else in the portal", () => {
    const text = { text: { updatedAt: "2026-11-12T10:00:00.000Z" } };
    expect(orgLegalHref(owner, "imprint", text, SITE)).toBe(
      "https://academy.example/organisations/acme%20ltd/legal/imprint",
    );
    expect(orgLegalHref(owner, "imprint", text, `${SITE}/`)).toBe(
      "https://academy.example/organisations/acme%20ltd/legal/imprint",
    );
    // No website in front of the portal (a self-hosted one), or not listed there: the portal's signed-in page.
    expect(orgLegalHref(owner, "imprint", text, null)).toBe("/o/acme%20ltd/legal/imprint");
    expect(orgLegalHref({ ...owner, listed: false }, "privacy", text, SITE)).toBe("/o/acme%20ltd/legal/privacy");
  });

  it("use the same rule in the API's emails, with the portal's address", () => {
    expect(
      organisationLegalPageUrl({ slug: "acme", listed: true }, "sales", {
        site: SITE,
        portal: "https://portal.academy.example",
      }),
    ).toBe("https://academy.example/organisations/acme/legal/sales");
    expect(
      organisationLegalPageUrl({ slug: "acme", listed: false }, "sales", {
        site: SITE,
        portal: "https://portal.academy.example/",
      }),
    ).toBe("https://portal.academy.example/o/acme/legal/sales");
    expect(websiteOfPortal("https://portal.academy.example")).toBe(SITE);
    expect(websiteOfPortal("https://academy.company.example")).toBeNull();
    expect(websiteOfPortal("not a url")).toBeNull();
  });

  it("link the website profile only where it exists", () => {
    expect(websiteProfileHref(owner, SITE)).toBe("https://academy.example/organisations/acme%20ltd");
    expect(websiteProfileHref(owner, null)).toBeNull();
    expect(websiteProfileHref({ ...owner, listed: false }, SITE)).toBeNull();
  });

  it("lists the published ones in their fixed order", () => {
    const legal = {
      withdrawal: { url: "https://example.org/w" },
      privacy: { termlyId: "86356b29-8673-421b-99d7-cef14e362cd0" },
      imprint: { text: { updatedAt: "2026-11-12T10:00:00.000Z" } },
    };
    expect(publishedLegal(legal).map((d) => d.doc)).toEqual(["imprint", "privacy", "withdrawal"]);
    expect(publishedLegal(legal, ["withdrawal"]).map((d) => d.doc)).toEqual(["withdrawal"]);
  });
});

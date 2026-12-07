// Pins the organisation's own legal texts in PATCH /v1/admin/organisation (organisation/routes.ts) as they are
// before the merge of the texts becomes its own step: an own text is rendered and kept with its date, the same text
// again keeps that date, a text that renders to nothing or is blank removes the document, the others stay.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, OrganisationProfileView } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const patch = async (u: AuthResponse, payload: object) =>
  (
    await ctx.app.inject({ method: "PATCH", url: "/v1/admin/organisation", headers: bearer(u.token), payload })
  ).json<OrganisationProfileView>();

describe("own legal texts (pins before the split of the profile route)", () => {
  it("renders an own text, keeps its date while unchanged, and removes it when it says nothing", async () => {
    const owner = await signup(ctx.app);
    const first = await patch(owner, {
      legal: { imprint: { text: "## Impressum\n\nMuster GmbH" }, privacy: "https://example.com/privacy" },
    });
    const imprint = first.organisation.legal.imprint as { text: { markdown: string; html: string; updatedAt: string } };
    expect(imprint.text.markdown).toBe("## Impressum\n\nMuster GmbH");
    expect(imprint.text.html).toContain("<h2>Impressum</h2>");
    expect(imprint.text.html).toContain("Muster GmbH");
    expect(first.organisation.legal.privacy).toEqual({ url: "https://example.com/privacy" });

    const again = await patch(owner, { legal: { imprint: { text: "## Impressum\n\nMuster GmbH" } } });
    expect(again.organisation.legal.imprint).toEqual(imprint);

    const script = await patch(owner, { legal: { imprint: { text: "<script>alert(1)</script>" } } });
    expect(script.organisation.legal.imprint).toBeUndefined();
    expect(script.organisation.legal.privacy).toEqual({ url: "https://example.com/privacy" });

    await patch(owner, { legal: { imprint: { text: "Neu" } } });
    const blank = await patch(owner, { legal: { imprint: { text: "   " } } });
    expect(blank.organisation.legal).toEqual({ privacy: { url: "https://example.com/privacy" } });
  });
});

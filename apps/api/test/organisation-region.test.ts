import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, OrganisationProfileView } from "@academy/contracts";
import { FakeProvider } from "../src/ai/fake.js";
import { redact } from "../src/ai/gateway.js";
import type { LlmProvider, TutorRequest } from "../src/ai/provider.js";
import { forgetRegion, inRegionOf, regionOf } from "../src/ai/region.js";
import { currentRegion, withRegion } from "../src/ai/region-scope.js";
import { PeopleRemover } from "../src/knowledge/people.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { seedKnowledge } from "./knowledge-helpers.js";

// The organisation's region for reading numbers (ADR 0514), with made-up numbers only.
let ctx: TestContext;
const calls: TutorRequest[] = [];
class SpyProvider extends FakeProvider {
  override async streamTutor(
    req: TutorRequest,
    onText: (d: string) => void,
    onCitation: Parameters<LlmProvider["streamTutor"]>[2],
  ) {
    calls.push(structuredClone({ ...req, signal: undefined }));
    return super.streamTutor(req, onText, onCitation);
  }
}

beforeAll(async () => {
  ctx = await createTestApp();
  ctx.services.ai.llm.fallback = new SpyProvider();
}, 60_000);
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

const profile = async (u: AuthResponse) =>
  ((await call(u, "GET", "/v1/admin/organisation")).json() as OrganisationProfileView).organisation;

/** What the model is sent for a question in the knowledge mode. */
async function sent(u: AuthResponse, text: string): Promise<string> {
  const id = (await call(u, "POST", "/v1/mentor/conversations", { scope: "knowledge" })).json().conversation.id;
  const res = await call(u, "POST", `/v1/mentor/conversations/${id}/messages`, { text });
  expect(res.statusCode, res.body).toBe(200);
  return JSON.stringify(calls.at(-1)!.turn);
}

describe("the organisation's region (ADR 0514)", () => {
  it("is kept in the profile, checked, and stands in for nothing when not given", async () => {
    const owner = await signup(ctx.app);
    expect(await profile(owner)).toMatchObject({ region: null, effectiveRegion: null });
    const unknown = await call(owner, "PATCH", "/v1/admin/organisation", { region: "XX" });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().error).toBe("region_unknown");
    expect((await call(owner, "PATCH", "/v1/admin/organisation", { region: "x1" })).statusCode).toBe(400);
    expect((await call(owner, "PATCH", "/v1/admin/organisation", { region: "es" })).statusCode).toBe(200);
    expect(await profile(owner)).toMatchObject({ region: "ES", effectiveRegion: "ES" });
    expect((await call(owner, "PATCH", "/v1/admin/organisation", { region: null })).statusCode).toBe(200);
    expect(await profile(owner)).toMatchObject({ region: null, effectiveRegion: null });
  });

  it("falls back to the seat, and is read again after a change", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    expect(await regionOf(ctx.services.sql, tenantId)).toBeNull();
    await call(owner, "PATCH", "/v1/admin/organisation", { seatCountry: "US" });
    expect(await profile(owner)).toMatchObject({ region: null, effectiveRegion: "US" });
    expect(await regionOf(ctx.services.sql, tenantId)).toBe("US");
    await call(owner, "PATCH", "/v1/admin/organisation", { region: "ES" });
    expect(await regionOf(ctx.services.sql, tenantId)).toBe("ES");
    forgetRegion(tenantId);
    expect(await inRegionOf(ctx.services.sql, tenantId, async () => currentRegion())).toBe("ES");
    expect(await inRegionOf(ctx.services.sql, null, async () => currentRegion())).toBeUndefined();
  });

  it("decides which national numbers of a question are masked before the model", async () => {
    const owner = await signup(ctx.app);
    await seedKnowledge(ctx, owner.user.tenantId, [
      { title: "Kontakte.txt", markdown: "# Kontakte\n\nRückrufe gehen an die Zentrale.", language: "es" },
    ]);
    const question = "Llamar al 612345678 o al +34 612 345 678, pedido 4711/2026.";
    // No region: the bare national number has no shape of one and stays; "+…" is masked.
    expect(await sent(owner, question)).toContain("Llamar al 612345678 o al [phone], pedido 4711/2026.");
    await call(owner, "PATCH", "/v1/admin/organisation", { region: "ES" });
    expect(await sent(owner, question)).toContain("Llamar al [phone] o al [phone], pedido 4711/2026.");
  }, 60_000);

  it("is read by redact and by the documents' masking inside its scope, and not outside", () => {
    const text = "Rufnummer 612345678";
    expect(redact(text)).toBe(text);
    expect(withRegion("ES", () => redact(text))).toBe("Rufnummer [phone]");
    expect(withRegion("ES", () => new PeopleRemover().text(text))).toBe("Rufnummer [phone]");
    expect(new PeopleRemover({ region: "ES" }).text(text)).toBe("Rufnummer [phone]");
    expect(withRegion(null, () => redact(text))).toBe(text);
  });
});

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bearer,
  catalogLearner,
  createTestApp,
  platformAccountSession,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import { assetPrefix } from "../src/media/pipeline.js";
import { signMediaToken, signOpenMediaToken, verifyMediaToken } from "../src/media/tokens.js";

/**
 * A media token opens its file only for people of its organisation (ADR 0337): a session there, or
 * a platform account with a membership there. A token copied to another sign-in opens nothing; a
 * listed course's preview film is open to anyone signed in, as its signed token says.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

async function film(tenantId: string, open = false) {
  const asset = randomUUID();
  await ctx.services.store.put(`${assetPrefix(tenantId, asset)}/hls/master.m3u8`, Buffer.from("#EXTM3U\n"));
  return `/v1/media/${open ? signOpenMediaToken(ctx.config.keys.media, asset, tenantId) : signMediaToken(ctx.config.keys.media, asset, tenantId)}/hls/master.m3u8`;
}
const play = (url: string, token: string) => ctx.app.inject({ method: "GET", url, headers: bearer(token) });

describe("a media token and whose sign-in it is (ADR 0337)", () => {
  it("plays for its organisation and for platform accounts with a membership there, for nobody else", async () => {
    const a = await signup(ctx.app),
      b = await signup(ctx.app);
    await publishOrganisation(ctx.app, a);
    const url = await film(a.user.tenantId!);
    expect((await play(url, a.token)).statusCode).toBe(200);
    // Someone of another organisation, signed in, with the address copied: no.
    const other = await play(url, b.token);
    expect(other.statusCode, other.body).toBe(403);
    expect(other.json().error).toBe("forbidden");
    // A free learner booked there: from their session there and from their account's own session alike.
    const email = `${randomUUID().slice(0, 8)}@media-org.test`;
    const inside = await catalogLearner(ctx, a.slug, { email });
    expect((await play(url, inside.token)).statusCode).toBe(200);
    const own = await platformAccountSession(ctx, { email });
    expect((await play(url, own.token)).statusCode).toBe(200);
    // A platform account without a membership there: no.
    const stranger = await platformAccountSession(ctx);
    expect((await play(url, stranger.token)).statusCode).toBe(403);
  });

  it("opens a listed course's preview film to anyone signed in, and the mark can't be forged", async () => {
    const a = await signup(ctx.app),
      b = await signup(ctx.app);
    const url = await film(a.user.tenantId!, true);
    expect((await play(url, b.token)).statusCode).toBe(200);
    expect((await play(url, (await platformAccountSession(ctx)).token)).statusCode).toBe(200);
    // The mark is part of the signed payload: added to a token by hand, it breaks the signature.
    const token = signMediaToken(ctx.config.keys.media, randomUUID(), a.user.tenantId!);
    const [payload, sig] = token.split(".");
    const claims = JSON.parse(Buffer.from(payload!, "base64url").toString());
    const forged = `${Buffer.from(JSON.stringify({ ...claims, o: 1 })).toString("base64url")}.${sig}`;
    expect(verifyMediaToken(ctx.config.keys.media, forged)).toBeNull();
  });
});

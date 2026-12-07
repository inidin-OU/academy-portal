import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { DEVICE_PAIRING_GRANT, LEARNING_APP_CLIENT_ID, topics, type AuthResponse } from "@academy/contracts";
import { eventTiming } from "../src/companion/events.js";
import {
  bearer,
  createTestApp,
  platformAccountSession,
  publishOrganisation,
  signup,
  waitMs,
  type TestContext,
} from "./helpers.js";

/** The learning app's event stream (ADR 0382). */

let ctx: TestContext;
let base: string;
beforeAll(async () => {
  ctx = await createTestApp();
  base = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  eventTiming.recheckMs = 300;
}, 60_000);
afterAll(() => ctx.close());

async function deviceKey() {
  const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
  const { kty, crv, x, y } = await exportJWK(publicKey);
  const jwk: JWK = { kty, crv, x, y };
  const api = ctx.config.cell.apiUrl.replace(/\/+$/, "");
  return (method: string, path: string, accessToken?: string) =>
    new SignJWT({
      jti: randomBytes(16).toString("base64url"),
      htm: method,
      htu: `${api}${path}`,
      ...(accessToken ? { ath: createHash("sha256").update(accessToken).digest("base64url") } : {}),
    })
      .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk })
      .setIssuedAt()
      .sign(privateKey);
}
type Proof = Awaited<ReturnType<typeof deviceKey>>;

async function pair(session: AuthResponse, proof: Proof) {
  const net = `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.11`;
  const p = (
    await ctx.app.inject({
      method: "POST",
      url: "/v1/me/devices/pairings",
      headers: bearer(session.token),
      remoteAddress: net,
    })
  ).json() as { pairingId: string; code: string };
  const claimed = await ctx.app.inject({
    method: "POST",
    url: "/v1/devices/pairings/claim",
    remoteAddress: net,
    headers: { dpop: await proof("POST", "/v1/devices/pairings/claim") },
    payload: {
      clientId: LEARNING_APP_CLIENT_ID,
      deviceName: "Pixel 9",
      platform: "android",
      appVersion: "0.1.1",
      code: p.code,
    },
  });
  const { claimId, matchNumber } = claimed.json() as { claimId: string; matchNumber: string };
  await ctx.app.inject({
    method: "POST",
    url: `/v1/me/devices/pairings/${p.pairingId}/confirm`,
    headers: bearer(session.token),
    payload: { matchNumber },
  });
  const tokens = await ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/token",
    headers: { "content-type": "application/x-www-form-urlencoded", dpop: await proof("POST", "/v1/oauth/token") },
    payload: new URLSearchParams({
      grant_type: DEVICE_PAIRING_GRANT,
      claim_id: claimId,
      client_id: LEARNING_APP_CLIENT_ID,
    }).toString(),
  });
  return tokens.json() as { access_token: string; device_id: string };
}

/** Opens the stream and collects its events. */
async function stream(proof: Proof, token: string) {
  const res = await fetch(`${base}/v1/me/events`, {
    headers: { authorization: `DPoP ${token}`, dpop: await proof("GET", "/v1/me/events", token) },
  });
  const events: { event: string; data: Record<string, unknown> }[] = [];
  let ended = false;
  const reading = (async () => {
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const event = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (event && data) events.push({ event, data: JSON.parse(data) });
      }
    }
    ended = true;
  })().catch(() => {
    ended = true;
  });
  const until = async (test: () => boolean, ms = waitMs(5000)) => {
    const start = Date.now();
    while (!test()) {
      if (Date.now() - start > ms) throw new Error(`timed out; events: ${JSON.stringify(events)}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  return { res, events, until, isEnded: () => ended, reading };
}

describe("the app's event stream", () => {
  it("follows every organisation of a free learner and their account, and ends when the device is disconnected", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const learner = await platformAccountSession(ctx);
    const joined = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/public/orgs/${owner.slug}/join`,
        headers: bearer(learner.token),
        payload: {},
      })
    ).json() as AuthResponse;
    const proof = await deviceKey();
    const device = await pair(learner, proof);
    const s = await stream(proof, device.access_token);
    expect(s.res.status).toBe(200);
    expect(s.res.headers.get("content-type")).toContain("text/event-stream");
    await s.until(() => s.events.some((e) => e.event === "resync"));
    expect(s.events.find((e) => e.event === "resync")!.data.organisations).toContain(owner.slug);

    await ctx.services.hub.publish(topics.user(joined.user.tenantId, joined.user.id), {
      kind: "inbox",
      conversationId: "c1",
    });
    await s.until(() => s.events.some((e) => e.data.conversationId === "c1"));
    expect(s.events.find((e) => e.data.conversationId === "c1")!.data).toMatchObject({
      kind: "inbox",
      organisation: owner.slug,
    });

    const [account] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from users where id = ${joined.user.id}`;
    await ctx.services.hub.publish(topics.account(account!.accountId), {
      kind: "platform.message",
      conversationId: "p1",
    });
    await s.until(() => s.events.some((e) => e.data.conversationId === "p1"));

    // Someone else's events never arrive.
    const other = await signup(ctx.app);
    await ctx.services.hub.publish(topics.user(other.user.tenantId, other.user.id), {
      kind: "inbox",
      conversationId: "not-mine",
    });

    const gone = await ctx.app.inject({
      method: "DELETE",
      url: `/v1/me/devices/${device.device_id}`,
      headers: bearer(learner.token),
    });
    expect(gone.statusCode).toBe(200);
    await s.until(() => s.isEnded());
    expect(s.events.some((e) => e.event === "ended")).toBe(true);
    expect(s.events.some((e) => e.data.conversationId === "not-mine")).toBe(false);
  });

  it("needs signing in and the device's key", async () => {
    expect((await fetch(`${base}/v1/me/events`)).status).toBe(401);
    const learner = await platformAccountSession(ctx);
    const proof = await deviceKey();
    const device = await pair(learner, proof);
    expect(
      (await fetch(`${base}/v1/me/events`, { headers: { authorization: `DPoP ${device.access_token}` } })).status,
    ).toBe(401);
  });
});

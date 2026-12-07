import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { DEVICE_PAIRING_GRANT, LEARNING_APP_CLIENT_ID } from "@academy/contracts";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { revokeEveryToken } from "../src/auth/accounts.js";
import { networkOf } from "../src/modules/mcp/pairing.js";
import { bearer, createTestApp, platformAccountSession, signup, type TestContext } from "./helpers.js";

/** Pairing the learning app from the portal (ADR 0363): QR or short code, typed number, DPoP-bound tokens. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

/** A device of the app: its own P-256 key, and proofs signed with it (RFC 9449). */
async function device() {
  const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
  const { kty, crv, x, y } = await exportJWK(publicKey);
  const jwk: JWK = { kty, crv, x, y };
  const api = ctx.config.cell.apiUrl.replace(/\/+$/, "");
  return {
    jwk,
    async proof(method: string, path: string, accessToken?: string, extra: Record<string, unknown> = {}) {
      return (
        new SignJWT({
          jti: randomBytes(16).toString("base64url"),
          htm: method,
          htu: `${api}${path}`,
          ...(accessToken ? { ath: createHash("sha256").update(accessToken).digest("base64url") } : {}),
          ...extra,
        })
          .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk })
          // A test may send an old proof on purpose.
          .setIssuedAt(typeof extra.iat === "number" ? extra.iat : undefined)
          .sign(privateKey)
      );
    },
  };
}
type Device = Awaited<ReturnType<typeof device>>;

const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
const formHeaders = { "content-type": "application/x-www-form-urlencoded" };

/** A random client address per test, so the claim's limits of one test don't reach the next. */
const address = () => `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.${(randomBytes(1)[0]! % 250) + 1}`;

async function start(token: string, remoteAddress?: string) {
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/me/devices/pairings",
    headers: bearer(token),
    ...(remoteAddress ? { remoteAddress } : {}),
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { pairingId: string; code: string; shortCode: string; link: string; expiresAt: string };
}

async function claim(d: Device, body: Record<string, unknown>, remoteAddress?: string) {
  return ctx.app.inject({
    method: "POST",
    url: "/v1/devices/pairings/claim",
    headers: { dpop: await d.proof("POST", "/v1/devices/pairings/claim") },
    ...(remoteAddress ? { remoteAddress } : {}),
    payload: {
      clientId: LEARNING_APP_CLIENT_ID,
      deviceName: "Pixel 9",
      platform: "android",
      appVersion: "0.4.0",
      ...body,
    },
  });
}

async function poll(d: Device, claimId: string) {
  return ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/token",
    headers: { ...formHeaders, dpop: await d.proof("POST", "/v1/oauth/token") },
    payload: form({ grant_type: DEVICE_PAIRING_GRANT, claim_id: claimId, client_id: LEARNING_APP_CLIENT_ID }),
  });
}

/** The whole pairing: start, claim, confirm, fetch. */
async function pair(token: string, d: Device) {
  const net = address();
  const p = await start(token, net);
  const claimed = await claim(d, { code: p.code }, net);
  expect(claimed.statusCode, claimed.body).toBe(200);
  const { claimId, matchNumber } = claimed.json() as { claimId: string; matchNumber: string };
  const ok = await ctx.app.inject({
    method: "POST",
    url: `/v1/me/devices/pairings/${p.pairingId}/confirm`,
    headers: bearer(token),
    payload: { matchNumber },
  });
  expect(ok.statusCode, ok.body).toBe(200);
  const tokens = await poll(d, claimId);
  expect(tokens.statusCode, tokens.body).toBe(200);
  return tokens.json() as {
    access_token: string;
    refresh_token: string;
    token_type: string;
    scope: string;
    device_id: string;
  };
}

const mcpList = async (d: Device, token: string, scheme = "DPoP", withProof = true) =>
  ctx.app.inject({
    method: "POST",
    url: "/v1/mcp",
    headers: {
      authorization: `${scheme} ${token}`,
      ...(withProof ? { dpop: await d.proof("POST", "/v1/mcp", token) } : {}),
    },
    payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  });

const refresh = async (d: Device | null, refreshToken: string) =>
  ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/token",
    headers: { ...formHeaders, ...(d ? { dpop: await d.proof("POST", "/v1/oauth/token") } : {}) },
    payload: form({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: LEARNING_APP_CLIENT_ID }),
  });

describe("pairing the learning app", () => {
  it("pairs through the code, the typed number and the device's key", async () => {
    const learner = await platformAccountSession(ctx);
    const d = await device();
    const net = address();
    const p = await start(learner.token, net);
    expect(p.code).toMatch(/^[A-Z2-7]{26}$/);
    expect(p.shortCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(p.link).toBe(`${ctx.config.webUrl.replace(/\/+$/, "")}/app/pair#v=1&c=${p.code}`);

    const waiting = await ctx.app.inject({
      method: "GET",
      url: `/v1/me/devices/pairings/${p.pairingId}`,
      headers: bearer(learner.token),
    });
    expect(waiting.json()).toEqual({ status: "waiting" });

    const claimed = await claim(d, { code: p.code }, net);
    expect(claimed.statusCode, claimed.body).toBe(200);
    const body = claimed.json() as { claimId: string; matchNumber: string; interval: number; expiresIn: number };
    expect(body.matchNumber).toMatch(/^[1-9][0-9]$/);
    expect(body).toMatchObject({ interval: 3, expiresIn: 300 });

    const seen = await ctx.app.inject({
      method: "GET",
      url: `/v1/me/devices/pairings/${p.pairingId}`,
      headers: bearer(learner.token),
    });
    expect(seen.json()).toEqual({
      status: "claimed",
      device: { name: "Pixel 9", platform: "android", appVersion: "0.4.0", sameNetwork: true },
    });

    expect((await poll(d, body.claimId)).json().error).toBe("authorization_pending");
    // Asking again at once is too soon (RFC 8628 §3.5).
    expect((await poll(d, body.claimId)).json().error).toBe("slow_down");

    const ok = await ctx.app.inject({
      method: "POST",
      url: `/v1/me/devices/pairings/${p.pairingId}/confirm`,
      headers: bearer(learner.token),
      payload: { matchNumber: body.matchNumber },
    });
    expect(ok.json()).toMatchObject({ status: "connected" });

    const tokens = await poll(d, body.claimId);
    expect(tokens.statusCode, tokens.body).toBe(200);
    const t = tokens.json();
    expect(t).toMatchObject({ token_type: "DPoP", expires_in: 3600, scope: "learn:read learn:write messages voice" });
    expect(t.device_id).toMatch(/^[0-9a-f-]{36}$/);
    // Exactly once.
    expect((await poll(d, body.claimId)).json().error).toBe("invalid_grant");

    // The account is told by email.
    const mail = (ctx.services.mailer as MemoryMailer).last(learner.user.email)!;
    expect(mail.subject).toContain("New device connected");
    expect(mail.text).toContain("Pixel 9 (android)");

    const devices = await ctx.app.inject({ method: "GET", url: "/v1/me/devices", headers: bearer(learner.token) });
    expect(devices.json().devices).toEqual([
      expect.objectContaining({ id: t.device_id, name: "Pixel 9", platform: "android", appVersion: "0.4.0" }),
    ]);
  });

  it("answers MCP and the app's REST routes only with a fresh proof of the device's key", async () => {
    const learner = await platformAccountSession(ctx);
    const d = await device();
    const t = await pair(learner.token, d);

    expect((await mcpList(d, t.access_token)).statusCode).toBe(200);
    // As Bearer, without a proof, with another key's proof: refused.
    expect((await mcpList(d, t.access_token, "Bearer", false)).statusCode).toBe(401);
    const missing = await mcpList(d, t.access_token, "DPoP", false);
    expect(missing.statusCode).toBe(401);
    expect(missing.json().error).toBe("invalid_dpop_proof");
    expect(missing.headers["www-authenticate"]).toContain("DPoP");
    const stranger = await device();
    expect((await mcpList(stranger, t.access_token)).json().error).toBe("invalid_dpop_proof");

    // One proof works once.
    const proof = await d.proof("POST", "/v1/mcp", t.access_token);
    const once = {
      method: "POST" as const,
      url: "/v1/mcp",
      headers: { authorization: `DPoP ${t.access_token}`, dpop: proof },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    };
    expect((await ctx.app.inject(once)).statusCode).toBe(200);
    expect((await ctx.app.inject(once)).json().error).toBe("invalid_dpop_proof");

    // A proof for another address, or too old.
    const elsewhere = await d.proof("POST", "/v1/elsewhere", t.access_token);
    expect((await ctx.app.inject({ ...once, headers: { ...once.headers, dpop: elsewhere } })).json().error).toBe(
      "invalid_dpop_proof",
    );
    const old = await d.proof("POST", "/v1/mcp", t.access_token, { iat: Math.floor(Date.now() / 1000) - 600 });
    expect((await ctx.app.inject({ ...once, headers: { ...once.headers, dpop: old } })).json().error).toBe(
      "invalid_dpop_proof",
    );

    // The app's REST route (voice scope) takes the same token with a proof.
    const rest = await ctx.app.inject({
      method: "GET",
      url: "/v1/me/dictation",
      headers: {
        authorization: `DPoP ${t.access_token}`,
        dpop: await d.proof("GET", "/v1/me/dictation", t.access_token),
      },
    });
    expect(rest.statusCode, rest.body).not.toBe(401);
    expect(rest.statusCode).not.toBe(403);
    const restBearer = await ctx.app.inject({
      method: "GET",
      url: "/v1/me/dictation",
      headers: bearer(t.access_token),
    });
    expect(restBearer.statusCode).toBe(401);

    // Signed-in media (offline copies, covers, files) take the device's token the same way.
    const cover = "/v1/covers/none.png";
    const media = await ctx.app.inject({
      method: "GET",
      url: cover,
      headers: { authorization: `DPoP ${t.access_token}`, dpop: await d.proof("GET", cover, t.access_token) },
    });
    expect(media.statusCode, media.body).not.toBe(401);
    expect((await ctx.app.inject({ method: "GET", url: cover, headers: bearer(t.access_token) })).statusCode).toBe(401);
    expect(
      (await ctx.app.inject({ method: "GET", url: cover, headers: { authorization: `DPoP ${t.access_token}` } }))
        .statusCode,
    ).toBe(401);

    // A paired device never pairs further devices: the pages want the person's own web session.
    const again = await ctx.app.inject({
      method: "POST",
      url: "/v1/me/devices/pairings",
      headers: {
        authorization: `DPoP ${t.access_token}`,
        dpop: await d.proof("POST", "/v1/me/devices/pairings", t.access_token),
      },
    });
    expect(again.statusCode).toBe(403);
  });

  it("refuses a wrong number once and for all", async () => {
    const learner = await platformAccountSession(ctx);
    const d = await device();
    const net = address();
    const p = await start(learner.token, net);
    const { claimId, matchNumber } = (await claim(d, { code: p.code }, net)).json() as {
      claimId: string;
      matchNumber: string;
    };
    const wrong = matchNumber === "10" ? "11" : "10";
    const res = await ctx.app.inject({
      method: "POST",
      url: `/v1/me/devices/pairings/${p.pairingId}/confirm`,
      headers: bearer(learner.token),
      payload: { matchNumber: wrong },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("wrong_number");
    // The right number afterwards doesn't help.
    const late = await ctx.app.inject({
      method: "POST",
      url: `/v1/me/devices/pairings/${p.pairingId}/confirm`,
      headers: bearer(learner.token),
      payload: { matchNumber },
    });
    expect(late.statusCode).toBe(409);
    expect((await poll(d, claimId)).json().error).toBe("access_denied");
  });

  it("takes each code once, the short one too, and tells no difference between unknown and used", async () => {
    const learner = await platformAccountSession(ctx);
    const net = address();
    const p = await start(learner.token, net);
    const first = await claim(await device(), { shortCode: p.shortCode }, net);
    expect(first.statusCode, first.body).toBe(200);
    // The long code was the same pairing: gone with it.
    for (const body of [{ code: p.code }, { shortCode: p.shortCode }, { code: "A".repeat(26) }]) {
      const res = await claim(await device(), body, net);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      expect(res.json().error).toBe("invalid_code");
    }
  });

  it("locks a network out after five wrong codes", async () => {
    const net = address();
    for (let i = 0; i < 5; i++)
      expect((await claim(await device(), { shortCode: "ABCDEFGH" }, net)).json().error).toBe("invalid_code");
    const blocked = await claim(await device(), { shortCode: "ABCDEFGH" }, net);
    expect(blocked.statusCode).toBe(429);
  });

  it("wants a proof to claim, and gives the tokens only to the key that claimed", async () => {
    const learner = await platformAccountSession(ctx);
    const net = address();
    const p = await start(learner.token, net);
    const noProof = await ctx.app.inject({
      method: "POST",
      url: "/v1/devices/pairings/claim",
      remoteAddress: net,
      payload: { clientId: LEARNING_APP_CLIENT_ID, code: p.code, deviceName: "x", platform: "ios", appVersion: "1" },
    });
    expect(noProof.statusCode).toBe(401);
    // The code is still good after a request without a proof.
    const d = await device();
    const { claimId, matchNumber } = (await claim(d, { code: p.code }, net)).json() as {
      claimId: string;
      matchNumber: string;
    };
    await ctx.app.inject({
      method: "POST",
      url: `/v1/me/devices/pairings/${p.pairingId}/confirm`,
      headers: bearer(learner.token),
      payload: { matchNumber },
    });
    expect((await poll(await device(), claimId)).json().error).toBe("invalid_grant");
    expect((await poll(d, claimId)).statusCode).toBe(200);
  });

  it("shows a device from another network as such", async () => {
    const learner = await platformAccountSession(ctx);
    const p = await start(learner.token, "192.0.2.10");
    await claim(await device(), { code: p.code }, "198.51.100.7");
    const seen = await ctx.app.inject({
      method: "GET",
      url: `/v1/me/devices/pairings/${p.pairingId}`,
      headers: bearer(learner.token),
    });
    expect(seen.json().device.sameNetwork).toBe(false);
    // Not someone else's pairing to look at.
    const other = await platformAccountSession(ctx);
    const foreign = await ctx.app.inject({
      method: "GET",
      url: `/v1/me/devices/pairings/${p.pairingId}`,
      headers: bearer(other.token),
    });
    expect(foreign.statusCode).toBe(404);
  });

  it("refreshes only with the device's key, and a reused refresh token ends that device alone", async () => {
    const learner = await platformAccountSession(ctx);
    const phone = await device();
    const notebook = await device();
    const a = await pair(learner.token, phone);
    const b = await pair(learner.token, notebook);

    // Without a proof: the device's to fix (401, try again); with another key's: invalid_grant. The device stays connected.
    const noProof = await refresh(null, a.refresh_token);
    expect(noProof.statusCode).toBe(401);
    expect(noProof.json().error).toBe("invalid_dpop_proof");
    expect(noProof.headers["www-authenticate"]).toContain("DPoP");
    expect((await refresh(notebook, a.refresh_token)).json().error).toBe("invalid_grant");
    const next = await refresh(phone, a.refresh_token);
    expect(next.statusCode, next.body).toBe(200);
    expect(next.json()).toMatchObject({ token_type: "DPoP", device_id: a.device_id });

    // The old one again, with the key: someone holds a copy; the phone is disconnected, the notebook not.
    expect((await refresh(phone, a.refresh_token)).json().error).toBe("invalid_grant");
    expect((await mcpList(phone, next.json().access_token)).statusCode).toBe(401);
    expect((await mcpList(notebook, b.access_token)).statusCode).toBe(200);
    const devices = await ctx.app.inject({ method: "GET", url: "/v1/me/devices", headers: bearer(learner.token) });
    expect(devices.json().devices.map((x: { id: string }) => x.id)).toEqual([b.device_id]);
  });

  it("gives a suspended account or membership no new tokens", async () => {
    const learner = await platformAccountSession(ctx);
    const phone = await device();
    const a = await pair(learner.token, phone);
    await ctx.services.sql`insert into account_moderation (account_id, kind, facts, ground, operator)
      values (${learner.user.id}, 'suspended', 'Suspended in the pairing test.', 'terms', 'test@platform.test')`;
    expect((await refresh(phone, a.refresh_token)).json().error).toBe("invalid_grant");

    const owner = await signup(ctx.app);
    const tablet = await device();
    const b = await pair(owner.token, tablet);
    await ctx.services.sql`update users set suspended_at = now() where id = ${owner.user.id}`;
    expect((await refresh(tablet, b.refresh_token)).json().error).toBe("invalid_grant");
  });

  it("signs a device out from the app, from the devices page, and with a new password", async () => {
    const learner = await platformAccountSession(ctx);
    const phone = await device();
    const tablet = await device();
    const notebook = await device();
    const a = await pair(learner.token, phone);
    const b = await pair(learner.token, tablet);
    const c = await pair(learner.token, notebook);

    // The app signs out (RFC 7009): only this device.
    await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/revoke",
      headers: formHeaders,
      payload: form({ token: a.refresh_token, token_type_hint: "refresh_token", client_id: LEARNING_APP_CLIENT_ID }),
    });
    expect((await mcpList(phone, a.access_token)).statusCode).toBe(401);
    expect((await mcpList(tablet, b.access_token)).statusCode).toBe(200);

    // The person disconnects the tablet in the portal.
    const gone = await ctx.app.inject({
      method: "DELETE",
      url: `/v1/me/devices/${b.device_id}`,
      headers: bearer(learner.token),
    });
    expect(gone.statusCode).toBe(200);
    expect((await mcpList(tablet, b.access_token)).statusCode).toBe(401);
    expect((await refresh(tablet, b.refresh_token)).json().error).toBe("invalid_grant");
    expect((await mcpList(notebook, c.access_token)).statusCode).toBe(200);

    // A new password ends what the old one set up, devices included.
    // A platform account's session names the account as its user.
    await revokeEveryToken(ctx.services.sql, learner.user.id);
    expect((await mcpList(notebook, c.access_token)).statusCode).toBe(401);
    const devices = await ctx.app.inject({ method: "GET", url: "/v1/me/devices", headers: bearer(learner.token) });
    expect(devices.json().devices).toEqual([]);
  });

  it("ends every device with “sign out on all devices”", async () => {
    const learner = await platformAccountSession(ctx);
    const d = await device();
    const t = await pair(learner.token, d);
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/me/sign-out-everywhere", headers: bearer(learner.token) }))
        .statusCode,
    ).toBe(204);
    expect((await mcpList(d, t.access_token)).statusCode).toBe(401);
    const [row] = await ctx.services.sql<
      { revoked: boolean }[]
    >`select revoked_at is not null as revoked from app_devices where id = ${t.device_id}`;
    expect(row?.revoked).toBe(true);
  });

  it("pairs a person in an organisation as that person there", async () => {
    const owner = await signup(ctx.app);
    const d = await device();
    const t = await pair(owner.token, d);
    expect((await mcpList(d, t.access_token)).statusCode).toBe(200);
    const [row] = await ctx.services.sql<
      { tenantId: string; userId: string; accountId: string | null }[]
    >`select tenant_id, user_id, account_id from app_devices where id = ${t.device_id}`;
    expect(row).toMatchObject({ tenantId: owner.user.tenantId, userId: owner.user.id, accountId: null });
    const [audit] = await ctx.services.sql<
      { action: string }[]
    >`select action from audit_log where tenant_id = ${owner.user.tenantId} and action = 'device.paired'`;
    expect(audit?.action).toBe("device.paired");
    // Signing out everywhere in the organisation ends the device too.
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/me/sign-out-everywhere", headers: bearer(owner.token) }))
        .statusCode,
    ).toBe(204);
    expect((await mcpList(d, t.access_token)).statusCode).toBe(401);
  });

  it("names the grant and DPoP in the metadata", async () => {
    const meta = (await ctx.app.inject({ method: "GET", url: "/.well-known/oauth-authorization-server" })).json();
    expect(meta.grant_types_supported).toContain(DEVICE_PAIRING_GRANT);
    expect(meta.dpop_signing_alg_values_supported).toEqual(["ES256"]);
    expect(meta.device_pairing_claim_endpoint).toBe(`${ctx.config.cell.apiUrl}/v1/devices/pairings/claim`);
  });

  it("groups addresses by /24 and /64", () => {
    expect(networkOf("203.0.113.9")).toBe("203.0.113.0/24");
    expect(networkOf("::ffff:203.0.113.200")).toBe("203.0.113.0/24");
    expect(networkOf("2001:db8:0:12::1")).toBe(networkOf("2001:0db8:0000:0012:ffff::2"));
    expect(networkOf("2001:db8:0:12::1")).not.toBe(networkOf("2001:db8:0:13::1"));
  });
});

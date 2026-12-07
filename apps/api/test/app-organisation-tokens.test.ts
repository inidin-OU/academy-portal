import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import {
  ACCESS_TOKEN_TYPE,
  DEVICE_PAIRING_GRANT,
  LEARNING_APP_CLIENT_ID,
  TOKEN_EXCHANGE_GRANT,
  type AuthResponse,
} from "@academy/contracts";
import {
  bearer,
  createTestApp,
  platformAccountSession,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";

/** A free learner's paired device enters one of their organisations by token exchange (RFC 8693, ADR 0381). */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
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

const form = { "content-type": "application/x-www-form-urlencoded" };

/** Pairs a device from this session; its account token and device id. */
async function pair(session: AuthResponse, proof: Proof) {
  const net = `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.9`;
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
    headers: { ...form, dpop: await proof("POST", "/v1/oauth/token") },
    payload: new URLSearchParams({
      grant_type: DEVICE_PAIRING_GRANT,
      claim_id: claimId,
      client_id: LEARNING_APP_CLIENT_ID,
    }).toString(),
  });
  expect(tokens.statusCode, tokens.body).toBe(200);
  return tokens.json() as { access_token: string; device_id: string };
}

async function exchange(proof: Proof, subject: string, audience: string) {
  return ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/token",
    headers: { ...form, dpop: await proof("POST", "/v1/oauth/token") },
    payload: new URLSearchParams({
      grant_type: TOKEN_EXCHANGE_GRANT,
      client_id: LEARNING_APP_CLIENT_ID,
      subject_token: subject,
      subject_token_type: ACCESS_TOKEN_TYPE,
      audience,
    }).toString(),
  });
}

const call = async (proof: Proof, token: string, path: string) =>
  ctx.app.inject({
    method: "GET",
    url: path,
    headers: { authorization: `DPoP ${token}`, dpop: await proof("GET", path, token) },
  });

describe("a free learner's device in an organisation", () => {
  it("exchanges its account token for one of an organisation the account learns in", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const learner = await platformAccountSession(ctx);
    const joined = await ctx.app.inject({
      method: "POST",
      url: `/v1/public/orgs/${owner.slug}/join`,
      headers: bearer(learner.token),
      payload: {},
    });
    expect(joined.statusCode, joined.body).toBe(201);
    const proof = await deviceKey();
    const device = await pair(learner, proof);

    // The account token alone has no organisation.
    expect((await call(proof, device.access_token, "/v1/me/courses")).json().error).toBe("no_organisation");
    const orgs = await call(proof, device.access_token, "/v1/me/organisations");
    expect(orgs.statusCode, orgs.body).toBe(200);
    expect(orgs.json().organisations.map((o: { slug: string }) => o.slug)).toContain(owner.slug);

    const res = await exchange(proof, device.access_token, owner.slug);
    expect(res.statusCode, res.body).toBe(200);
    const inside = res.json() as {
      access_token: string;
      token_type: string;
      issued_token_type: string;
      expires_in: number;
      refresh_token?: string;
      scope: string;
      organisation: { slug: string };
    };
    expect(inside).toMatchObject({
      token_type: "DPoP",
      issued_token_type: ACCESS_TOKEN_TYPE,
      organisation: { slug: owner.slug },
    });
    expect(inside.refresh_token).toBeUndefined();
    expect(inside.expires_in).toBeLessThanOrEqual(3600);
    expect(inside.scope).not.toContain("purchase");
    expect((await call(proof, inside.access_token, "/v1/me/courses")).statusCode).toBe(200);
    // Only with the device's key.
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: "/v1/me/courses",
          headers: { authorization: `DPoP ${inside.access_token}` },
        })
      ).statusCode,
    ).toBe(401);
    // An organisation token is no subject: no hopping on from there.
    expect((await exchange(proof, inside.access_token, owner.slug)).json().error).toBe("invalid_grant");

    // Exchanged tokens that ran out go with the next exchange.
    const membership = (joined.json() as AuthResponse).user.id;
    const ranOut = () =>
      ctx.services
        .sql`select 1 from access_tokens where user_id = ${membership} and expires_at < now() - interval '1 day'`;
    await ctx.services
      .sql`update access_tokens set expires_at = now() - interval '2 days' where user_id = ${membership}`;
    expect(await ranOut()).toHaveLength(1);
    expect((await exchange(proof, device.access_token, owner.slug)).statusCode).toBe(200);
    expect(await ranOut()).toHaveLength(0);

    // Disconnecting the device in the portal ends both at once.
    const gone = await ctx.app.inject({
      method: "DELETE",
      url: `/v1/me/devices/${device.device_id}`,
      headers: bearer(learner.token),
    });
    expect(gone.statusCode, gone.body).toBe(200);
    expect((await call(proof, inside.access_token, "/v1/me/courses")).statusCode).toBe(401);
    expect((await call(proof, device.access_token, "/v1/me/organisations")).statusCode).toBe(401);
  });

  it("refuses another key, an organisation the account is not in, and anything but the app's device token", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const stranger = await signup(ctx.app);
    const learner = await platformAccountSession(ctx);
    await ctx.app.inject({
      method: "POST",
      url: `/v1/public/orgs/${owner.slug}/join`,
      headers: bearer(learner.token),
      payload: {},
    });
    const proof = await deviceKey();
    const device = await pair(learner, proof);

    const other = await deviceKey();
    expect((await exchange(other, device.access_token, owner.slug)).json().error).toBe("invalid_grant");
    expect((await exchange(proof, device.access_token, stranger.slug)).json().error).toBe("invalid_target");
    expect((await exchange(proof, device.access_token, "no-such-organisation")).json().error).toBe("invalid_target");
    // Without a proof.
    const bare = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/token",
      headers: form,
      payload: new URLSearchParams({
        grant_type: TOKEN_EXCHANGE_GRANT,
        client_id: LEARNING_APP_CLIENT_ID,
        subject_token: device.access_token,
        subject_token_type: ACCESS_TOKEN_TYPE,
        audience: owner.slug,
      }).toString(),
    });
    expect(bare.statusCode).toBe(401);
    // A session JWT or a made-up token is no subject.
    expect((await exchange(proof, learner.token, owner.slug)).json().error).toBe("invalid_grant");
    expect((await exchange(proof, `acad_${ctx.config.cell.id}_${"x".repeat(43)}`, owner.slug)).json().error).toBe(
      "invalid_grant",
    );
  });

  it("is in the server's metadata", async () => {
    const meta = (await ctx.app.inject({ method: "GET", url: "/.well-known/oauth-authorization-server" })).json() as {
      grant_types_supported: string[];
    };
    expect(meta.grant_types_supported).toContain(TOKEN_EXCHANGE_GRANT);
  });
});

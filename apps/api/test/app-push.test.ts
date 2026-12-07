import { createDecipheriv, createECDH, createHash, hkdfSync, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeProtectedHeader, exportJWK, generateKeyPair, importJWK, jwtVerify, SignJWT, type JWK } from "jose";
import { DEVICE_PAIRING_GRANT, LEARNING_APP_CLIENT_ID, topics, type AuthResponse } from "@academy/contracts";
import { encryptForDevice } from "../src/companion/webpush.js";
import { devicesOfTopic, startWaker, wake, vapidKey } from "../src/companion/push.js";
import { revokeEveryToken } from "../src/auth/accounts.js";
import {
  bearer,
  createTestApp,
  platformAccountSession,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";

/** Push wake-ups without Google (ADR 0386): Web Push (RFC 8030, 8291, 8292) to the device's own endpoint. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const b64u = (s: string) => Buffer.from(s, "base64url");

/** The receiving side of RFC 8291, for the tests. */
function decrypt(body: Buffer, uaPrivate: Buffer, auth: Buffer): Buffer {
  const salt = body.subarray(0, 16);
  const idlen = body[20]!;
  const asPublic = body.subarray(21, 21 + idlen);
  const ua = createECDH("prime256v1");
  ua.setPrivateKey(uaPrivate);
  const shared = ua.computeSecret(asPublic);
  const ikm = Buffer.from(
    hkdfSync("sha256", shared, auth, Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPublic]), 32),
  );
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const sealed = body.subarray(21 + idlen);
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
  expect(plain[plain.length - 1]).toBe(2);
  return plain.subarray(0, plain.length - 1);
}

/** A device's push keys, as a push service hands them to the app. */
function deviceKeys() {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const auth = randomBytes(16);
  return {
    priv: ua.getPrivateKey(),
    auth,
    keys: { p256dh: ua.getPublicKey().toString("base64url"), auth: auth.toString("base64url") },
  };
}

describe("the encryption (RFC 8291)", () => {
  it("gives the body of the RFC's example (Appendix A)", () => {
    const as = createECDH("prime256v1");
    as.setPrivateKey(b64u("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"));
    const body = encryptForDevice(
      Buffer.from("When I grow up, I want to be a watermelon"),
      {
        p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        auth: "BTBZMqHH6r4Tts7J_aSIgg",
      },
      as,
      b64u("DGv6ra1nlYgDCS1FRnbzlw"),
    );
    expect(body.toString("base64url")).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  it("is read back by the device with its own key and secret, a fresh key each time", () => {
    const d = deviceKeys();
    const one = encryptForDevice(Buffer.from('{"t":"wake"}'), d.keys);
    const two = encryptForDevice(Buffer.from('{"t":"wake"}'), d.keys);
    expect(decrypt(one, d.priv, d.auth).toString()).toBe('{"t":"wake"}');
    expect(one.subarray(21, 86).equals(two.subarray(21, 86))).toBe(false);
  });
});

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
  const net = `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.17`;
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

const as = async (proof: Proof, token: string, method: "GET" | "PUT" | "DELETE", path: string, payload?: object) =>
  ctx.app.inject({
    method,
    url: path,
    headers: { authorization: `DPoP ${token}`, dpop: await proof(method, path, token) },
    ...(payload ? { payload } : {}),
  });

/** A push service that records what it gets. */
function pushService(status = 201) {
  const got: { url: string; headers: Headers; body: Buffer }[] = [];
  const fetchImpl = (async (url: string | URL, init: RequestInit = {}) => {
    got.push({ url: String(url), headers: new Headers(init.headers), body: Buffer.from(init.body as Uint8Array) });
    return new Response(null, { status });
  }) as never;
  return { got, fetchImpl };
}
const log = { error: () => undefined, warn: () => undefined };

describe("a device's push registration", () => {
  it("registers only a paired device, for itself, and wakes it with an encrypted, VAPID-signed message", async () => {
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
    const d = deviceKeys();

    const vapid = await as(proof, device.access_token, "GET", "/v1/app/push/vapid");
    expect(vapid.json().publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/);
    // A session is no device.
    const session = await ctx.app.inject({
      method: "PUT",
      url: "/v1/app/push",
      headers: bearer(learner.token),
      payload: { endpoint: "https://push.example/up/1", keys: d.keys },
    });
    expect(session.json().error).toBe("device_only");
    expect(
      (
        await as(proof, device.access_token, "PUT", "/v1/app/push", {
          endpoint: "http://push.example/up/1",
          keys: d.keys,
        })
      ).statusCode,
    ).toBe(400);
    const reg = await as(proof, device.access_token, "PUT", "/v1/app/push", {
      endpoint: "https://push.example/up/1",
      keys: d.keys,
    });
    expect(reg.statusCode, reg.body).toBe(200);

    // The organisation's inbox and the account both find the free learner's device.
    const [acc] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from users where id = ${joined.user.id}`;
    expect(
      (await devicesOfTopic(ctx.services.sql, topics.user(joined.user.tenantId, joined.user.id))).map(
        (t) => t.deviceId,
      ),
    ).toEqual([device.device_id]);
    expect((await devicesOfTopic(ctx.services.sql, topics.account(acc!.accountId))).map((t) => t.deviceId)).toEqual([
      device.device_id,
    ]);

    const svc = pushService();
    const deps = {
      sql: ctx.services.sql,
      kms: ctx.services.kms,
      subject: ctx.config.webUrl,
      log,
      fetchImpl: svc.fetchImpl,
    };
    const [target] = await devicesOfTopic(ctx.services.sql, topics.account(acc!.accountId));
    expect(await wake(deps, target!)).toBe("sent");
    expect(await wake(deps, target!)).toBe("skipped"); // once a minute at most
    const sent = svc.got[0]!;
    expect(sent.url).toBe("https://push.example/up/1");
    expect(sent.headers.get("content-encoding")).toBe("aes128gcm");
    expect(decrypt(sent.body, d.priv, d.auth).toString()).toBe('{"t":"wake"}');
    const m = /^vapid t=([^,]+), k=([A-Za-z0-9_-]{87})$/.exec(sent.headers.get("authorization")!)!;
    const key = await vapidKey(ctx.services.sql, ctx.services.kms);
    const pub = b64u(m[2]!);
    const { payload } = await jwtVerify(
      m[1]!,
      await importJWK(
        {
          kty: "EC",
          crv: "P-256",
          x: pub.subarray(1, 33).toString("base64url"),
          y: pub.subarray(33).toString("base64url"),
        },
        "ES256",
      ),
    );
    expect(m[2]).toBe(key.publicKey);
    expect(payload).toMatchObject({ aud: "https://push.example", sub: ctx.config.webUrl });
    expect(decodeProtectedHeader(m[1]!).alg).toBe("ES256");

    // Disconnecting the device takes its registration along.
    await ctx.app.inject({
      method: "DELETE",
      url: `/v1/me/devices/${device.device_id}`,
      headers: bearer(learner.token),
    });
    expect(await devicesOfTopic(ctx.services.sql, topics.account(acc!.accountId))).toEqual([]);
    // Gone, not only hidden: the endpoint at the push service is personal data (ADR 0386 §1).
    expect(await ctx.services.sql`select 1 from app_device_push where device_id = ${device.device_id}`).toHaveLength(0);
    // The account's pairing and disconnecting are in the platform's log.
    const logged = await ctx.services.sql<{ action: string; actorId: string }[]>`
      select action, actor_id from platform_audit_log where target = ${`app_device:${device.device_id}`} order by seq`;
    expect(logged).toEqual([
      { action: "device.paired", actorId: acc!.accountId },
      { action: "device.disconnected", actorId: acc!.accountId },
    ]);
  });

  it("forgets the push registration on every way a device ends, here a new password everywhere", async () => {
    const learner = await platformAccountSession(ctx);
    const proof = await deviceKey();
    const device = await pair(learner, proof);
    expect(
      (
        await as(proof, device.access_token, "PUT", "/v1/app/push", {
          endpoint: "https://push.example/up/9",
          keys: deviceKeys().keys,
        })
      ).statusCode,
    ).toBe(200);
    const [acc] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from app_devices where id = ${device.device_id}`;
    await revokeEveryToken(ctx.services.sql, acc!.accountId);
    expect(await ctx.services.sql`select 1 from app_device_push where device_id = ${device.device_id}`).toHaveLength(0);
  });

  it("drops an endpoint the push service says is gone, and wakes on the realtime hub", async () => {
    const learner = await platformAccountSession(ctx);
    const proof = await deviceKey();
    const device = await pair(learner, proof);
    const d = deviceKeys();
    await as(proof, device.access_token, "PUT", "/v1/app/push", {
      endpoint: "https://push.example/up/2",
      keys: d.keys,
    });
    const [acc] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from app_devices where id = ${device.device_id}`;

    const svc = pushService();
    const sub = ctx.services.redis.duplicate();
    const stop = await startWaker({
      sql: ctx.services.sql,
      kms: ctx.services.kms,
      subject: ctx.config.webUrl,
      log,
      sub,
      fetchImpl: svc.fetchImpl,
    });
    await ctx.services.hub.publish(topics.account(acc!.accountId), { kind: "platform.message", conversationId: "x" });
    for (let i = 0; i < 100 && !svc.got.length; i++) await new Promise((r) => setTimeout(r, 30));
    await stop();
    sub.disconnect();
    expect(svc.got.map((g) => g.url)).toEqual(["https://push.example/up/2"]);

    await ctx.services.sql`update app_device_push set last_sent_at = null where device_id = ${device.device_id}`;
    const gone = pushService(410);
    const [target] = await devicesOfTopic(ctx.services.sql, topics.account(acc!.accountId));
    expect(
      await wake(
        { sql: ctx.services.sql, kms: ctx.services.kms, subject: ctx.config.webUrl, log, fetchImpl: gone.fetchImpl },
        target!,
      ),
    ).toBe("gone");
    expect(await devicesOfTopic(ctx.services.sql, topics.account(acc!.accountId))).toEqual([]);

    // The device unregisters itself too.
    await as(proof, device.access_token, "PUT", "/v1/app/push", {
      endpoint: "https://push.example/up/3",
      keys: d.keys,
    });
    expect((await as(proof, device.access_token, "DELETE", "/v1/app/push")).json()).toEqual({ registered: false });
  });
});

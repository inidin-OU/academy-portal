// One key per purpose (ADR 0619): the derivation, the overlap of the switch, the old links, and the session tokens.
import { createHash, createHmac } from "node:crypto";
import Fastify from "fastify";
import fastifyJwt from "@fastify/jwt";
import { describe, expect, it } from "vitest";
import { OVERLAP_DAYS, PURPOSE_LABELS, PurposeKeys, oldIdentityPepper } from "../src/crypto/purpose-keys.js";
import { acceptOlderSessionKeys, verifyHs256 } from "../src/auth/session-key-overlap.js";
import { signMediaToken, verifyMediaToken } from "../src/media/tokens.js";
import { unsubscribeToken, verifyUnsubscribeToken } from "../src/mail/unsubscribe.js";
import { checkServer } from "../src/config-server.js";

const ROOT = "r".repeat(48);
const DAY = 86_400_000;
const USER = "11111111-1111-4111-8111-111111111111";
const CONSENT = "22222222-2222-4222-8222-222222222222";

/** The keys as a server has them right after the switch (migration 0586 just ran). */
const switched = () => {
  const keys = new PurposeKeys(ROOT);
  keys.setOverlapFrom(new Date());
  return keys;
};

describe("purpose keys: the derivation", () => {
  it("gives each purpose its own key, never the root, the same on every server", () => {
    const keys = new PurposeKeys(ROOT);
    const all = (Object.keys(PURPOSE_LABELS) as (keyof typeof PURPOSE_LABELS)[])
      .filter((p) => p !== "unsubscribe")
      .map((p) => keys[p].key);
    expect(new Set(all).size).toBe(all.length);
    for (const k of all) {
      expect(k).toMatch(/^[0-9a-f]{64}$/);
      expect(k).not.toBe(ROOT);
    }
    expect(new PurposeKeys(ROOT).session.key).toBe(keys.session.key);
    expect(new PurposeKeys("s".repeat(48)).session.key).not.toBe(keys.session.key);
  });

  it("keeps the identity pepper and the preview hosts' names as they were", () => {
    expect(oldIdentityPepper(ROOT)).toBe(createHash("sha256").update(`identity:${ROOT}`).digest("hex"));
    expect(new PurposeKeys(ROOT).labPreviewHosts).toBe(createHmac("sha256", ROOT).update("lab-preview").digest("hex"));
  });
});

describe("purpose keys: the overlap", () => {
  it("accepts the old key only from the switch until OVERLAP_DAYS later", () => {
    const keys = new PurposeKeys(ROOT);
    expect(keys.media.accepted()).toEqual([keys.media.key]);
    const since = new Date();
    keys.setOverlapFrom(since);
    expect(keys.media.accepted()).toEqual([keys.media.key, ROOT]);
    expect(keys.media.accepted(since.getTime() + OVERLAP_DAYS * DAY + 1)).toEqual([keys.media.key]);
    keys.setOverlapFrom(null);
    expect(keys.session.accepted()).toEqual([keys.session.key]);
  });

  it("opens a media link signed with the root during the overlap, not after", () => {
    const keys = switched();
    const old = signMediaToken({ purpose: "media", key: ROOT, accepted: () => [ROOT] }, "asset", "tenant");
    expect(verifyMediaToken(keys.media, old)).toMatchObject({ a: "asset", t: "tenant" });
    keys.setOverlapFrom(new Date(Date.now() - (OVERLAP_DAYS + 1) * DAY));
    expect(verifyMediaToken(keys.media, old)).toBeNull();
    expect(verifyMediaToken(keys.media, signMediaToken(keys.media, "asset", "tenant"))).not.toBeNull();
  });
});

describe("purpose keys: unsubscribe links", () => {
  it("opens new links and, for good, those of emails sent before the switch", () => {
    const keys = new PurposeKeys(ROOT); // no overlap at all: the old links still work
    expect(
      verifyUnsubscribeToken(
        keys.unsubscribe,
        unsubscribeToken(keys.unsubscribe, USER, "course_recommendations", CONSENT),
      ),
    ).toEqual({
      userId: USER,
      kind: "course_recommendations",
      consentId: CONSENT,
    });
    // A link as the API made it before ADR 0619: the key from the root with the label "academy unsubscribe key v2".
    const oldKey = createHmac("sha256", ROOT).update("academy unsubscribe key v2").digest();
    const mac = createHmac("sha256", oldKey).update(`v2\ncourse_recommendations\n${USER}\n${CONSENT}`).digest();
    const old = `v2.course_recommendations.${USER}.${CONSENT}.${mac.subarray(0, 18).toString("base64url")}`;
    expect(verifyUnsubscribeToken(keys.unsubscribe, old)?.consentId).toBe(CONSENT);
    // The new links are not signed with the old key.
    expect(unsubscribeToken(keys.unsubscribe, USER, "course_recommendations", CONSENT)).not.toBe(old);
    expect(verifyUnsubscribeToken(new PurposeKeys("s".repeat(48)).unsubscribe, old)).toBeNull();
  });
});

describe("purpose keys: session tokens", () => {
  async function app(keys: PurposeKeys) {
    const a = Fastify();
    await a.register(fastifyJwt, { secret: keys.session.key, sign: { expiresIn: "1h" } });
    acceptOlderSessionKeys(a, keys.session);
    await a.ready();
    return a;
  }
  /** A token as the API signed it before ADR 0619: HS256 with the root. */
  async function oldToken(claims: object) {
    const a = Fastify();
    await a.register(fastifyJwt, { secret: ROOT, sign: { expiresIn: "1h" } });
    await a.ready();
    return a.jwt.sign(claims as never);
  }

  it("signs with the session key and verifies an old token only during the overlap", async () => {
    const keys = switched();
    const a = await app(keys);
    const fresh = a.jwt.sign({ sub: "u1" } as never);
    expect(verifyHs256(fresh, keys.session.key)).toMatchObject({ sub: "u1" });
    expect(verifyHs256(fresh, ROOT)).toBeNull();
    const old = await oldToken({ sub: "u2" });
    expect(a.jwt.verify<{ sub: string }>(old).sub).toBe("u2");
    keys.setOverlapFrom(null);
    expect(() => a.jwt.verify(old)).toThrow();
    expect(a.jwt.verify<{ sub: string }>(fresh).sub).toBe("u1");
  });

  it("refuses an old token that is expired, unsigned or of another algorithm", async () => {
    const a = await app(switched());
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const body = b64({ sub: "u3", exp: Math.floor(Date.now() / 1000) + 600 });
    expect(() => a.jwt.verify(`${b64({ alg: "none" })}.${body}.`)).toThrow();
    const sig = (h: string, k: string) => createHmac("sha256", k).update(`${h}.${body}`).digest("base64url");
    const hs512 = b64({ alg: "HS512", typ: "JWT" });
    expect(() => a.jwt.verify(`${hs512}.${body}.${sig(hs512, ROOT)}`)).toThrow();
    const hs256 = b64({ alg: "HS256", typ: "JWT" });
    expect(a.jwt.verify<{ sub: string }>(`${hs256}.${body}.${sig(hs256, ROOT)}`).sub).toBe("u3");
    const expired = b64({ sub: "u4", exp: Math.floor(Date.now() / 1000) - 1 });
    const mac = createHmac("sha256", ROOT).update(`${hs256}.${expired}`).digest("base64url");
    expect(() => a.jwt.verify(`${hs256}.${expired}.${mac}`)).toThrow();
  });
});

describe("IDENTITY_PEPPER", () => {
  const prod = {
    NODE_ENV: "production" as const,
    JWT_SECRET: ROOT,
    AUTH_MODE: "standard" as const,
    COMMONS_FETCH_ALLOW_PRIVATE: false,
  };
  it("is required in production", () => {
    const parsed = {
      ...prod,
      HOST: "",
      PORT: 1,
      TRUST_PROXY: "",
      DATABASE_URL: "postgres://academy@127.0.0.1:5432/academy",
      REDIS_URL: "redis://127.0.0.1:6379",
      JWT_TTL: "8h",
    };
    expect(() => checkServer(parsed, { NODE_ENV: "production" })).toThrow(/IDENTITY_PEPPER must be set/);
    expect(() => checkServer({ ...parsed, IDENTITY_PEPPER: "p".repeat(32) }, { NODE_ENV: "production" })).not.toThrow();
  });
});

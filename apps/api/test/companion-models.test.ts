import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { compactVerify, decodeProtectedHeader, exportJWK, generateKeyPair, importJWK, SignJWT, type JWK } from "jose";
import {
  DEVICE_PAIRING_GRANT,
  LEARNING_APP_CLIENT_ID,
  MODEL_CATALOG_JWS_TYPE,
  type ModelCatalogPayload,
} from "@academy/contracts";
import { fetchNextModel, modelKey, parseRange, sweepModelFiles } from "../src/companion/models.js";
import { MODEL_BYTES_PER_DAY } from "../src/companion/model-routes.js";
import { bearer, createTestApp, platformAccountSession, type TestContext } from "./helpers.js";

/** The learning app's model catalog (ADR 0378): signed list, files with Range, fetching from the source. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const SEED = "ministral-3-3b-instruct-2512-q4_k_m";
const content = randomBytes(64 * 1024 + 17);
const sha = createHash("sha256").update(content).digest("hex");
const log = { error: () => undefined, warn: () => undefined };

/** A small listed test model, its file in the store unless `stored` is false. */
async function testModel(
  opts: { listed?: boolean; stored?: boolean; state?: string; format?: "gguf" | "litertlm" } = {},
) {
  const id = `test-${randomBytes(4).toString("hex")}`;
  const format = opts.format ?? "gguf";
  const fileName = `Tiny-Test.${format}`;
  await ctx.services.sql`
    insert into companion_models (id, display_name, family, format, provider, license_spdx, license_url, min_ram_mb,
      file_name, size_bytes, sha256, source_url, listed)
    values (${id}, 'Tiny test', 'tiny', ${format}, 'Test', 'Apache-2.0', 'https://www.apache.org/licenses/LICENSE-2.0', 1024,
      ${fileName}, ${content.length}, ${sha}, ${`https://models.example/tiny.${format}`}, ${opts.listed ?? true})
  `;
  await ctx.services.sql`update companion_models set state = ${opts.state ?? "ready"} where id = ${id}`;
  if (opts.stored ?? true) await ctx.services.store.put(modelKey({ id, sha256: sha, fileName }), content);
  return { id, fileName };
}

async function catalog(token: string) {
  const res = await ctx.app.inject({ method: "GET", url: "/v1/companion/models/catalog", headers: bearer(token) });
  expect(res.statusCode, res.body).toBe(200);
  const jws = (res.json() as { catalog: string }).catalog;
  const keys = (await ctx.app.inject({ method: "GET", url: "/v1/companion/models/catalog-keys" })).json() as {
    keys: (JWK & { kid: string })[];
  };
  const header = decodeProtectedHeader(jws);
  const key = keys.keys.find((k) => k.kid === header.kid)!;
  const { payload } = await compactVerify(jws, await importJWK(key, "ES256"));
  return { header, payload: JSON.parse(new TextDecoder().decode(payload)) as ModelCatalogPayload };
}

describe("the signed catalog", () => {
  it("publishes its public key without signing in, and nothing private", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/v1/companion/models/catalog-keys" });
    expect(res.statusCode).toBe(200);
    const { keys } = res.json() as { keys: Record<string, string>[] };
    expect(keys[0]).toMatchObject({ kty: "EC", crv: "P-256", alg: "ES256", use: "sig" });
    expect(keys[0]).not.toHaveProperty("d");
  });

  it("needs signing in", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/v1/companion/models/catalog" });
    expect(res.statusCode).toBe(401);
  });

  it("lists only listed models whose file is there, signed for this origin", async () => {
    const learner = await platformAccountSession(ctx);
    const ready = await testModel();
    const hidden = await testModel({ listed: false });
    const missing = await testModel({ state: "pending", stored: false });
    const { header, payload } = await catalog(learner.token);
    expect(header).toMatchObject({ alg: "ES256", typ: MODEL_CATALOG_JWS_TYPE });
    expect(payload.origin).toBe(ctx.config.cell.apiUrl);
    expect(new Date(payload.expiresAt).getTime() - new Date(payload.issuedAt).getTime()).toBe(24 * 3600 * 1000);
    const ids = payload.models.map((m) => m.id);
    expect(ids).toContain(ready.id);
    expect(ids).not.toContain(hidden.id);
    expect(ids).not.toContain(missing.id);
    // The seeded prototype model waits for its file.
    expect(ids).not.toContain(SEED);
    const entry = payload.models.find((m) => m.id === ready.id)!;
    expect(entry.files).toEqual([
      {
        name: ready.fileName,
        sizeBytes: content.length,
        sha256: sha,
        url: `${ctx.config.cell.apiUrl}/v1/companion/models/${ready.id}/files/${ready.fileName}`,
      },
    ]);
    expect(entry.license).toEqual({ spdx: "Apache-2.0", url: "https://www.apache.org/licenses/LICENSE-2.0" });
    // No details filled in: none of their fields (ADR 0392).
    for (const k of [
      "version",
      "parameterCount",
      "quantization",
      "contextTokens",
      "languages",
      "capabilities",
      "summary",
      "releasedOn",
    ]) {
      expect(entry, k).not.toHaveProperty(k);
    }
  });

  it("carries what the model is, signed with it, and a change raises the version (ADR 0392)", async () => {
    const learner = await platformAccountSession(ctx);
    const m = await testModel();
    const before = (await catalog(learner.token)).payload.catalogVersion;
    await ctx.services.sql`
      update companion_models set version = '1.2', parameter_count = 3400000000, quantization = 'Q4_K_M', context_tokens = 262144,
        languages = array['de', 'en'], capabilities = array['chat', 'instructions'], summary_de = 'Klein und sparsam.',
        released_on = date '2025-12-02'
      where id = ${m.id}
    `;
    const { payload } = await catalog(learner.token);
    expect(payload.catalogVersion).toBeGreaterThan(before);
    const entry = payload.models.find((e) => e.id === m.id)!;
    expect(entry).toMatchObject({
      version: "1.2",
      parameterCount: 3400000000,
      quantization: "Q4_K_M",
      contextTokens: 262144,
      languages: ["de", "en"],
      capabilities: ["chat", "instructions"],
      summary: { de: "Klein und sparsam." },
      releasedOn: "2025-12-02",
    });
    expect(entry.summary).not.toHaveProperty("en");
  });

  it("refuses capabilities outside the fixed set and malformed languages", async () => {
    const m = await testModel();
    await expect(
      ctx.services.sql`update companion_models set capabilities = array['mind_reading'] where id = ${m.id}`,
    ).rejects.toThrow();
    await expect(
      ctx.services.sql`update companion_models set languages = array['German'] where id = ${m.id}`,
    ).rejects.toThrow();
  });

  it("describes the prototype's model from its maker's card", async () => {
    const [seed] = await ctx.services.sql<
      { version: string; quantization: string; contextTokens: number; languages: string[]; capabilities: string[] }[]
    >`
      select version, quantization, context_tokens, languages, capabilities from companion_models where id = ${SEED}
    `;
    expect(seed).toMatchObject({ version: "25.12", quantization: "Q4_K_M", contextTokens: 262144 });
    expect(seed!.languages).toEqual(["en", "fr", "es", "de", "it", "pt", "nl", "zh", "ja", "ko", "ar"]);
    expect(seed!.capabilities).not.toContain("vision"); // its image encoder is a separate file, not served
  });

  it("carries a LiteRT-LM bundle like a GGUF file, and the format must match the file (ADR 0405)", async () => {
    const learner = await platformAccountSession(ctx);
    const m = await testModel({ format: "litertlm" });
    const entry = (await catalog(learner.token)).payload.models.find((e) => e.id === m.id)!;
    expect(entry.format).toBe("litertlm");
    expect(entry.files[0]!.name).toBe("Tiny-Test.litertlm");
    const part = await ctx.app.inject({
      method: "GET",
      url: `/v1/companion/models/${m.id}/files/${m.fileName}`,
      headers: { ...bearer(learner.token), range: "bytes=10-19" },
    });
    expect(part.statusCode).toBe(206);
    expect(part.rawPayload.equals(content.subarray(10, 20))).toBe(true);
    // A GGUF name under the LiteRT-LM format (or the other way round) is refused.
    await expect(
      ctx.services.sql`update companion_models set file_name = 'Tiny-Test.gguf' where id = ${m.id}`,
    ).rejects.toThrow();
    await expect(ctx.services.sql`update companion_models set format = 'onnx' where id = ${m.id}`).rejects.toThrow();
  });

  it("lists the test models for the device comparison from their makers' cards (ADR 0405)", async () => {
    const rows = await ctx.services.sql<
      {
        id: string;
        format: string;
        fileName: string;
        sizeBytes: string;
        listed: boolean;
        licenseSpdx: string;
        contextTokens: number;
      }[]
    >`
      select id, format, file_name, size_bytes, listed, license_spdx, context_tokens from companion_models
      where id in ('gemma-4-e2b-it-litertlm', 'gemma-4-e4b-it-litertlm', 'qwen3.5-2b-q4_k_m', 'qwen3.5-4b-q4_k_m') order by id
    `;
    expect(rows.map((r) => [r.id, r.format, r.fileName, Number(r.sizeBytes)])).toEqual([
      ["gemma-4-e2b-it-litertlm", "litertlm", "gemma-4-E2B-it.litertlm", 2588147712],
      ["gemma-4-e4b-it-litertlm", "litertlm", "gemma-4-E4B-it.litertlm", 3659530240],
      ["qwen3.5-2b-q4_k_m", "gguf", "Qwen3.5-2B-Q4_K_M.gguf", 1280835840],
      ["qwen3.5-4b-q4_k_m", "gguf", "Qwen3.5-4B-Q4_K_M.gguf", 2740937888],
    ]);
    expect(rows.every((r) => r.listed && r.licenseSpdx === "Apache-2.0")).toBe(true);
    expect(rows.find((r) => r.id === "gemma-4-e2b-it-litertlm")!.contextTokens).toBe(32768);
  });

  it("raises its version with every change, also when a row goes", async () => {
    const learner = await platformAccountSession(ctx);
    const before = (await catalog(learner.token)).payload.catalogVersion;
    const m = await testModel();
    const added = (await catalog(learner.token)).payload.catalogVersion;
    expect(added).toBeGreaterThan(before);
    await ctx.services.sql`delete from companion_models where id = ${m.id}`;
    expect((await catalog(learner.token)).payload.catalogVersion).toBeGreaterThan(added);
    // The fetch's progress alone changes nothing the app sees.
    const n = await testModel({ state: "fetching", stored: false });
    const v = (await catalog(learner.token)).payload.catalogVersion;
    await ctx.services.sql`update companion_models set fetched_bytes = 10 where id = ${n.id}`;
    expect((await catalog(learner.token)).payload.catalogVersion).toBe(v);
  });
});

describe("the files", () => {
  const file = (m: { id: string; fileName: string }, headers: Record<string, string> = {}) =>
    ctx.app.inject({ method: "GET", url: `/v1/companion/models/${m.id}/files/${m.fileName}`, headers });

  it("serves a listed file whole and in ranges, to signed-in people only", async () => {
    const learner = await platformAccountSession(ctx);
    const m = await testModel();
    expect((await file(m)).statusCode).toBe(401);
    const whole = await file(m, bearer(learner.token));
    expect(whole.statusCode, whole.body).toBe(200);
    expect(whole.rawPayload.equals(content)).toBe(true);
    expect(whole.headers["accept-ranges"]).toBe("bytes");
    expect(whole.headers["content-length"]).toBe(String(content.length));
    const rest = await file(m, { ...bearer(learner.token), range: "bytes=1000-" });
    expect(rest.statusCode).toBe(206);
    expect(rest.headers["content-range"]).toBe(`bytes 1000-${content.length - 1}/${content.length}`);
    expect(rest.rawPayload.equals(content.subarray(1000))).toBe(true);
    const bad = await file(m, { ...bearer(learner.token), range: `bytes=${content.length}-` });
    expect(bad.statusCode).toBe(416);
  });

  it("serves nothing unlisted, unfetched or under another name", async () => {
    const learner = await platformAccountSession(ctx);
    const hidden = await testModel({ listed: false });
    const pending = await testModel({ state: "pending", stored: false });
    const m = await testModel();
    expect((await file(hidden, bearer(learner.token))).statusCode).toBe(404);
    expect((await file(pending, bearer(learner.token))).statusCode).toBe(404);
    expect((await file({ id: m.id, fileName: "other.gguf" }, bearer(learner.token))).statusCode).toBe(404);
    expect((await file({ id: m.id, fileName: "..%2F..%2Fsecrets" }, bearer(learner.token))).statusCode).toBe(404);
  });

  it("stops at the daily limit per person", async () => {
    const learner = await platformAccountSession(ctx);
    const m = await testModel();
    // The person's counter: the key the first download made.
    const before = new Set(await ctx.services.redis.keys("companion-model-bytes:*"));
    expect((await file(m, bearer(learner.token))).statusCode).toBe(200);
    const key = (await ctx.services.redis.keys("companion-model-bytes:*")).find((k) => !before.has(k))!;
    expect(Number(await ctx.services.redis.get(key))).toBe(content.length);
    await ctx.services.redis.set(key, MODEL_BYTES_PER_DAY - 10);
    const res = await file(m, bearer(learner.token));
    expect(res.statusCode, res.body).toBe(429);
    expect((res.json() as { error: string }).error).toBe("download_limit");
  });

  it("parses ranges as RFC 9110 allows", () => {
    expect(parseRange(undefined, 100)).toBeNull();
    expect(parseRange("bytes=0-9", 100)).toEqual([0, 9]);
    expect(parseRange("bytes=90-", 100)).toEqual([90, 99]);
    expect(parseRange("bytes=-10", 100)).toEqual([90, 99]);
    expect(parseRange("bytes=50-500", 100)).toEqual([50, 99]);
    expect(parseRange("bytes=100-", 100)).toBe("bad");
    expect(parseRange("bytes=0-1,5-6", 100)).toBeNull();
  });
});

describe("a paired device", () => {
  async function device() {
    const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
    const { kty, crv, x, y } = await exportJWK(publicKey);
    const jwk: JWK = { kty, crv, x, y };
    const api = ctx.config.cell.apiUrl.replace(/\/+$/, "");
    return async (method: string, path: string, accessToken?: string) =>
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

  it("reads the catalog and downloads with its key", async () => {
    const learner = await platformAccountSession(ctx);
    const proof = await device();
    const net = `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.7`;
    const p = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/me/devices/pairings",
        headers: bearer(learner.token),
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
        appVersion: "0.1.0",
        code: p.code,
      },
    });
    const { claimId, matchNumber } = claimed.json() as { claimId: string; matchNumber: string };
    await ctx.app.inject({
      method: "POST",
      url: `/v1/me/devices/pairings/${p.pairingId}/confirm`,
      headers: bearer(learner.token),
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
    expect(tokens.statusCode, tokens.body).toBe(200);
    const token = (tokens.json() as { access_token: string }).access_token;
    const m = await testModel();

    const list = await ctx.app.inject({
      method: "GET",
      url: "/v1/companion/models/catalog",
      headers: { authorization: `DPoP ${token}`, dpop: await proof("GET", "/v1/companion/models/catalog", token) },
    });
    expect(list.statusCode, list.body).toBe(200);
    const path = `/v1/companion/models/${m.id}/files/${m.fileName}`;
    const part = await ctx.app.inject({
      method: "GET",
      url: path,
      headers: { authorization: `DPoP ${token}`, dpop: await proof("GET", path, token), range: "bytes=0-99" },
    });
    expect(part.statusCode, part.body).toBe(206);
    expect(part.rawPayload.equals(content.subarray(0, 100))).toBe(true);
    // Without a proof of its key the token is worth nothing.
    const bare = await ctx.app.inject({ method: "GET", url: path, headers: { authorization: `DPoP ${token}` } });
    expect(bare.statusCode).toBe(401);
  });
});

describe("fetching from the source", () => {
  beforeEach(async () => {
    // Only the test's own row is pending.
    await ctx.services.sql`update companion_models set state = 'failed' where state in ('pending', 'fetching')`;
  });
  const source =
    (body: Buffer, status = 200) =>
    async () =>
      new Response(new Uint8Array(body), { status, headers: { "content-length": String(body.length) } });
  const deps = (fetchImpl: () => Promise<Response>) => ({
    sql: ctx.services.sql,
    store: ctx.services.store,
    storageDir: ctx.config.storageDir,
    log,
    reserveBytes: 0,
    fetchImpl: fetchImpl as never,
  });
  const row = async (id: string) =>
    (
      await ctx.services.sql<
        { state: string; error: string | null; fetchedBytes: string }[]
      >`select state, error, fetched_bytes from companion_models where id = ${id}`
    )[0]!;

  it("keeps a file that matches its size and SHA-256", async () => {
    const m = await testModel({ state: "pending", stored: false });
    expect(await fetchNextModel(deps(source(content)))).toBe(true);
    expect(await row(m.id)).toMatchObject({ state: "ready", error: null });
    expect(await ctx.services.store.size(modelKey({ id: m.id, sha256: sha, fileName: m.fileName }))).toBe(
      content.length,
    );
    expect(await fetchNextModel(deps(source(content)))).toBe(false); // nothing left
  });

  it("drops a file that does not match, and says why", async () => {
    const m = await testModel({ state: "pending", stored: false });
    const wrong = Buffer.from(content);
    wrong[5] = wrong[5]! ^ 1;
    await fetchNextModel(deps(source(wrong)));
    const r = await row(m.id);
    expect(r.state).toBe("failed");
    expect(r.error).toMatch(/does not match/);
    expect(await ctx.services.store.size(modelKey({ id: m.id, sha256: sha, fileName: m.fileName }))).toBeNull();
  });

  it("fails on an error of the source or a wrong length", async () => {
    const a = await testModel({ state: "pending", stored: false });
    await fetchNextModel(deps(source(Buffer.from("nope"), 404)));
    expect(await row(a.id)).toMatchObject({ state: "failed", error: "the source answered 404" });
    const b = await testModel({ state: "pending", stored: false });
    await fetchNextModel(deps(source(content.subarray(0, 100))));
    expect((await row(b.id)).error).toMatch(/sends 100 bytes/);
  });

  it("fetches a changed file anew and removes the old one", async () => {
    const m = await testModel();
    const oldKey = modelKey({ id: m.id, sha256: sha, fileName: m.fileName });
    const other = randomBytes(1000);
    const otherSha = createHash("sha256").update(other).digest("hex");
    await ctx.services
      .sql`update companion_models set sha256 = ${otherSha}, size_bytes = ${other.length} where id = ${m.id}`;
    expect((await row(m.id)).state).toBe("pending");
    await sweepModelFiles(ctx.services.sql, ctx.services.store);
    expect(await ctx.services.store.size(oldKey)).toBeNull();
    await fetchNextModel(deps(source(other)));
    expect((await row(m.id)).state).toBe("ready");
    await ctx.services.sql`delete from companion_models where id = ${m.id}`;
    await sweepModelFiles(ctx.services.sql, ctx.services.store);
    expect(await ctx.services.store.size(modelKey({ id: m.id, sha256: otherSha, fileName: m.fileName }))).toBeNull();
  });

  it("refuses when the disk would get too full", async () => {
    const m = await testModel({ state: "pending", stored: false });
    await fetchNextModel({ ...deps(source(content)), reserveBytes: Number.MAX_SAFE_INTEGER });
    expect((await row(m.id)).error).toMatch(/not enough disk space/);
  });
});

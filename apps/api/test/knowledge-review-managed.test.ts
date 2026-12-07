import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTenant } from "../src/db/client.js";
import { outboundFetch } from "../src/integrations/http.js";
import { managedIo, probeReview, reviewFor, type ProbeIo } from "../src/knowledge/review-connection.js";
import { addUser, bearer, createTestApp, signup, type TestContext, failureCode, UNTRUSTED_CERT } from "./helpers.js";

/** The review model the platform runs for an organisation in its own network (ADR 0486). */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.app.close();
});

const call = (token: string, method: "GET" | "PUT", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(token),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });

const INTERNAL = "https://10.20.30.21:8443";
const KEY = "platform-review-key-1";

/** A vLLM server in the platform's network, as a probe sees it. */
const vllm: ProbeIo = {
  async json(url) {
    if (new URL(url).pathname === "/v1/models")
      return { status: 200, body: { data: [{ id: "qwen3.5-2b", owned_by: "vllm" }] } };
    return { status: 404, body: null };
  },
  async tls() {
    return { address: "10.20.30.21", certSha256: "cd".repeat(32) };
  },
};

/** What the console does (as the table's owner here): sets it, the key sealed with its key. */
async function runFor(tenantId: string) {
  const sealed = ctx.services.kms.sealConsoleSecret(KEY).toString("base64");
  await ctx.services.sql`
    insert into knowledge_review_managed (tenant_id, base_url, api_key, model, server, address, cert_sha256, checked_at, set_by)
    values (${tenantId}, ${INTERNAL}, ${sealed}, 'qwen3.5-2b', 'vllm', '10.20.30.21', ${"cd".repeat(32)}, now(), 'ops@example.org')
  `;
}

async function organisation() {
  const owner = await signup(ctx.app);
  await ctx.services.sql`update tenants set knowledge_sources = true where id = ${owner.user.tenantId}`;
  return owner;
}

describe("a review model the platform runs (ADR 0486)", () => {
  it("shows the organisation its model, never the address or the key, and locks its own fields while on", async () => {
    const owner = await organisation();
    await runFor(owner.user.tenantId);
    const got = await call(owner.token, "GET", "/v1/admin/knowledge/review-connection");
    expect(got.statusCode).toBe(200);
    expect(got.json()).toEqual({
      connection: null,
      managed: {
        model: "qwen3.5-2b",
        server: "vllm",
        state: "ok",
        checkedAt: expect.any(String),
        setAt: expect.any(String),
        enabled: true,
        switchedAt: null,
        switchedBy: null,
      },
    });
    expect(got.body).not.toContain("10.20.30.21");
    expect(got.body).not.toContain(KEY);
    // Its own can't be set while the platform's is on.
    const own = await call(owner.token, "PUT", "/v1/admin/knowledge/review-connection", {
      url: "https://review.example.org",
      model: "qwen3.5:2b",
      apiKey: "secret-key-1",
      declared: true,
    });
    expect([own.statusCode, own.json().error]).toEqual([409, "review_managed"]);
  });

  it("is the organisation's to switch on and off, logged, and only by its administrators", async () => {
    const owner = await organisation();
    const switchTo = (enabled: boolean, token = owner.token) =>
      call(token, "PUT", "/v1/admin/knowledge/review-connection/managed", { enabled });
    // Nothing to switch before the platform sets one.
    expect((await switchTo(false)).statusCode).toBe(404);
    await runFor(owner.user.tenantId);
    const off = await switchTo(false);
    expect(off.statusCode).toBe(200);
    expect(off.json().managed).toMatchObject({ enabled: false, switchedAt: expect.any(String) });
    expect((await switchTo(true)).json().managed.enabled).toBe(true);
    const actions = await ctx.services.sql<{ action: string }[]>`
      select action from audit_log where tenant_id = ${owner.user.tenantId} and action like 'knowledge.review_managed%' order by created_at
    `;
    expect(actions.map((a) => a.action)).toEqual(["knowledge.review_managed_off", "knowledge.review_managed_on"]);
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await switchTo(false, trainer.token)).statusCode).toBe(403);
  });

  it("lets the portal write only the check and the switch, never the address, the key or the model", async () => {
    const owner = await organisation();
    await runFor(owner.user.tenantId);
    const tenantId = owner.user.tenantId;
    for (const change of [
      (tx: import("../src/db/client.js").Tx) => tx`update knowledge_review_managed set base_url = 'https://127.0.0.1'`,
      (tx: import("../src/db/client.js").Tx) => tx`update knowledge_review_managed set api_key = null`,
      (tx: import("../src/db/client.js").Tx) => tx`update knowledge_review_managed set model = 'other'`,
      (tx: import("../src/db/client.js").Tx) => tx`update knowledge_review_managed set ca_cert = 'x'`,
      (tx: import("../src/db/client.js").Tx) => tx`delete from knowledge_review_managed`,
      (tx: import("../src/db/client.js").Tx) =>
        tx`insert into knowledge_review_managed (tenant_id, base_url, model) values (${tenantId}, 'https://10.0.0.1', 'm')`,
    ])
      await expect(withTenant(ctx.services.sql, { tenantId }, change)).rejects.toMatchObject({ code: "42501" });
    await withTenant(
      ctx.services.sql,
      { tenantId },
      (tx) => tx`update knowledge_review_managed set org_enabled = false, state = 'failed', checked_at = now()`,
    );
  });

  it("serves the pipeline while on, else the organisation's own (or none)", async () => {
    const owner = await organisation();
    const tenantId = owner.user.tenantId;
    const { sql, keyring } = ctx.services;
    expect((await reviewFor(sql, keyring, tenantId, vllm)).kind).toBe("none");
    await runFor(tenantId);
    expect((await reviewFor(sql, keyring, tenantId, vllm)).kind).toBe("ready");
    await call(owner.token, "PUT", "/v1/admin/knowledge/review-connection/managed", { enabled: false });
    expect((await reviewFor(sql, keyring, tenantId, vllm)).kind).toBe("none");
    // On again, but its server fails: documents wait with a reason of their own, nothing reads in its place.
    await call(owner.token, "PUT", "/v1/admin/knowledge/review-connection/managed", { enabled: true });
    await sql`update knowledge_review_managed set checked_at = now() - interval '2 days' where tenant_id = ${tenantId}`;
    const down: ProbeIo = { ...vllm, json: async () => ({ status: 503, body: null }) };
    expect(await reviewFor(sql, keyring, tenantId, down)).toEqual({
      kind: "unavailable",
      reason: "review_managed_failed",
    });
    // The check's message stays out of the organisation's view.
    const view = await call(owner.token, "GET", "/v1/admin/knowledge/review-connection");
    expect(view.json().managed.state).toBe("failed");
    // A whole 503, not the milliseconds of a timestamp such as 13:21:43.503Z.
    expect(view.body).not.toMatch(/(?<![\d.])503(?!\d)/);
    // Tried again after a quarter of an hour, and back.
    await sql`update knowledge_review_managed set checked_at = now() - interval '20 minutes' where tenant_id = ${tenantId}`;
    expect((await reviewFor(sql, keyring, tenantId, vllm)).kind).toBe("ready");
  });
});

// A vLLM stand-in at 127.0.0.1 whose certificate an internal authority issued, as on the platform's network.
const dir = mkdtempSync(join(tmpdir(), "academy-review-ca-"));
const openssl = (...args: string[]) => spawnSync("openssl", args, { cwd: dir, encoding: "utf8" });
const hasOpenssl = openssl("version").status === 0;

describe.skipIf(!hasOpenssl)("the platform's own server behind an internal authority (ADR 0486)", () => {
  it("is reached with its authority, and only with it", async () => {
    const ec = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes"];
    for (const ca of ["lab-ca", "other-ca"])
      expect(
        openssl(
          "req",
          "-x509",
          ...ec,
          "-days",
          "1",
          "-subj",
          `/CN=${ca}`,
          "-addext",
          "basicConstraints=critical,CA:TRUE",
          "-keyout",
          `${ca}.key`,
          "-out",
          `${ca}.crt`,
        ).status,
      ).toBe(0);
    expect(
      openssl("req", "-new", ...ec, "-subj", "/CN=127.0.0.1", "-keyout", "srv.key", "-out", "srv.csr").status,
    ).toBe(0);
    writeFileSync(join(dir, "srv.ext"), "subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n");
    expect(
      openssl(
        "x509",
        "-req",
        "-in",
        "srv.csr",
        "-CA",
        "lab-ca.crt",
        "-CAkey",
        "lab-ca.key",
        "-set_serial",
        "1",
        "-days",
        "1",
        "-extfile",
        "srv.ext",
        "-out",
        "srv.crt",
      ).status,
    ).toBe(0);
    const server = createServer(
      { key: readFileSync(join(dir, "srv.key")), cert: readFileSync(join(dir, "srv.crt")) },
      (req, res) => {
        const json = (body: unknown) =>
          res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
        if (req.url === "/v1/models") return json({ data: [{ id: "qwen3.5-2b", owned_by: "vllm" }] });
        res.writeHead(404).end();
      },
    );
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      const url = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const ca = readFileSync(join(dir, "lab-ca.crt"), "utf8");
      const seen = await probeReview({ url, apiKey: "k", model: "qwen3.5-2b" }, managedIo(ca));
      expect(seen).toMatchObject({
        server: "vllm",
        address: "127.0.0.1",
        certSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      });
      // Another authority isn't trusted, nor are the public ones.
      const other = readFileSync(join(dir, "other-ca.crt"), "utf8");
      await expect(probeReview({ url, apiKey: "k", model: "qwen3.5-2b" }, managedIo(other))).rejects.toMatchObject({
        code: "unreachable",
      });
      // Refused for its certificate, not for any other reason (ADR 0518: the code, not fetch's wording).
      expect(await failureCode(outboundFetch(`${url}/v1/models`, { allowPrivate: true }))).toMatch(UNTRUSTED_CERT);
      // An organisation's own address never reaches it: private addresses stay closed.
      await expect(outboundFetch(`${url}/v1/models`, { allowPrivate: false, ca })).rejects.toThrow(/private address/);
    } finally {
      server.close();
    }
  });
});

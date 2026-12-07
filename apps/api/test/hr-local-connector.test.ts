import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { connectorPaths, type HrRunView, type PortalMessage } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let httpBase: string;
let wsBase: string;
const txt = new Map<string, string[]>();
beforeAll(async () => {
  ctx = await createTestApp();
  ctx.services.dns.resolveTxt = async (name) => {
    const v = txt.get(name);
    if (!v) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return v.map((x) => [x]);
  };
  httpBase = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  wsBase = httpBase.replace("http", "ws");
});
afterAll(async () => {
  await ctx.close();
});
const call = (method: "GET" | "POST" | "PUT", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

const manifest = {
  id: "test.people",
  name: { en: "Test people" },
  version: "1.0.0",
  protocol: 1,
  publisher: "tests",
  contentTypes: [],
  capabilities: { sync: true, people: true },
  settings: [{ key: "password", type: "secret", label: { en: "Directory password" }, required: true, scope: "local" }],
  sourceSettings: [],
};

/** A connector at the customer: answers `test` and `people`, uploading the list over the data API. */
async function connect(token: string, people: () => unknown[]) {
  const ws = new WebSocket(`${wsBase}${connectorPaths.channel}`, { headers: { authorization: `Bearer ${token}` } });
  await new Promise((resolve, reject) =>
    ws
      .once("open", resolve)
      .once("unexpected-response", (_req, res) => reject(new Error(`refused ${res.statusCode}`)))
      .once("error", reject),
  );
  const welcome = new Promise((resolve) =>
    ws.on("message", (raw) => {
      if ((JSON.parse(raw.toString()) as PortalMessage).op === "welcome") resolve(true);
    }),
  );
  ws.on("message", async (raw) => {
    const msg = JSON.parse(raw.toString()) as PortalMessage;
    if (msg.op !== "request") return;
    const reply = (result: unknown) => ws.send(JSON.stringify({ op: "result", id: msg.id, ok: true, result }));
    if (msg.method === "test") return reply({ account: "ldap://dc01" });
    if (msg.method === "people") {
      const { requestId } = msg.params as { requestId: string };
      const res = await fetch(`${httpBase}${connectorPaths.peopleResult(requestId)}`, {
        method: "PUT",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ people: people() }),
      });
      return reply({ uploaded: res.ok, count: people().length });
    }
  });
  ws.send(JSON.stringify({ op: "hello", protocol: 1, manifest, host: "hr01", local: { password: true } }));
  await welcome;
  return ws;
}

async function organisation() {
  const org = await signup(ctx.app);
  const c = (
    await call("POST", "/v1/admin/sso/connections", org.token, {
      provider: "microsoft",
      name: "Entra",
      directoryId: randomUUID(),
      clientId: "c",
      clientSecret: "secret-1234",
    })
  ).json().connection;
  const domain = `lc-${randomBytes(4).toString("hex")}.test`;
  const record = (await call("POST", `/v1/admin/sso/connections/${c.id}/domains`, org.token, { domain })).json()
    .connection.domains[0].record;
  txt.set(record.name, [record.value]);
  await call("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);
  return { org, domain };
}

describe("people from a local connector (ADR 0063)", () => {
  it("signs in without knowledge sources, delivers people over its channel, and syncs no documents", async () => {
    const { org, domain } = await organisation();
    const [tenant] = await ctx.services.sql<
      { knowledgeSources: boolean }[]
    >`select knowledge_sources from tenants where id = ${org.user.tenantId}`;
    expect(tenant!.knowledgeSources).toBe(false);

    // A connector made elsewhere is still refused while knowledge sources are off.
    const created = await call("POST", "/v1/admin/hr/connector", org.token, { name: "Directory", type: "test.people" });
    expect(created.statusCode, created.body).toBe(201);
    const { connector, token } = created.json() as { connector: { id: string }; token: string };
    expect(token).toMatch(/^ck_/);

    // Not connected yet: saving fails with the reason.
    expect(
      (await call("PUT", "/v1/admin/hr", org.token, { kind: "connector", connectorId: connector.id })).statusCode,
    ).toBe(502);
    let directory: () => unknown[] = () => [
      {
        externalId: "g-1",
        email: `lea@${domain}`,
        firstName: "Lea",
        lastName: "Lang",
        active: true,
        fields: { department: "Finance", employeeNumber: "7" },
      },
      {
        externalId: "g-2",
        email: `max@${domain}`,
        firstName: "Max",
        lastName: "Moos",
        active: true,
        fields: { department: "Finance" },
        managerExternalId: "g-1",
      },
      { externalId: "g-3", email: `old@${domain}`, firstName: "Old", active: false, endDate: "2024-06-30", fields: {} },
    ];
    const ws = await connect(token, () => directory());
    const saved = await call("PUT", "/v1/admin/hr", org.token, { kind: "connector", connectorId: connector.id });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().connection.connector).toMatchObject({ id: connector.id, online: true, people: true });

    const preview = (await call("POST", "/v1/admin/hr/preview", org.token)).json().run as HrRunView;
    expect(preview).toMatchObject({ status: "succeeded", counts: { people: 3, create: 2 } });
    const run = (await call("POST", "/v1/admin/hr/run", org.token, { previewRunId: preview.id })).json()
      .run as HrRunView;
    expect(run.status, run.error ?? "").toBe("succeeded");
    const [lea] = await ctx.services.sql<
      { id: string; department: string }[]
    >`select id, department from users where email = ${`lea@${domain}`}`;
    expect(lea!.department).toBe("Finance");
    const [max] = await ctx.services.sql<
      { managerId: string }[]
    >`select manager_id from users where email = ${`max@${domain}`}`;
    expect(max!.managerId).toBe(lea!.id);

    // Only for people: document endpoints stay shut while knowledge sources are off.
    const docs = await fetch(`${httpBase}${connectorPaths.documents(randomUUID())}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(docs.status).toBe(403);
    // Nobody waits for an unknown request; a list that doesn't fit the protocol fails the run.
    expect(
      (
        await fetch(`${httpBase}${connectorPaths.peopleResult(randomUUID())}`, {
          method: "PUT",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: '{"people":[]}',
        })
      ).status,
    ).toBe(404);
    directory = () => [{ externalId: "", email: null, active: true }];
    expect((await call("POST", "/v1/admin/hr/run", org.token)).json().run.status).toBe("failed");
    // The knowledge list does not show it.
    await ctx.services.sql`update tenants set knowledge_sources = true where id = ${org.user.tenantId}`;
    expect(
      ((await call("GET", "/v1/admin/knowledge/connectors", org.token)).json().connectors as { id: string }[]).some(
        (c) => c.id === connector.id,
      ),
    ).toBe(false);
    ws.close();
  });

  it("keeps an ordinary connector out while knowledge sources are off", async () => {
    const { org } = await organisation();
    // A connector made for knowledge sources (inserted as the knowledge settings would).
    const token = `ck_test_${randomBytes(32).toString("base64url")}`;
    const { createHash } = await import("node:crypto");
    await ctx.services
      .sql`insert into knowledge_connectors (tenant_id, name, mode, connector_type, token_hash, token_prefix)
      values (${org.user.tenantId}, 'Files', 'customer', 'test.people', ${createHash("sha256").update(token).digest("hex")}, ${token.slice(0, 14)})`;
    await expect(connect(token, () => [])).rejects.toThrow(/refused 403/);
  });
});

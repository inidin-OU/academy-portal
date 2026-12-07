import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  DocumentMetaInput,
  KnowledgePersonAccess,
  KnowledgePrincipalView,
  KnowledgeSearchResult,
} from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { hashConnectorToken } from "../src/knowledge/connectors.js";
import { resolvePerson } from "../src/knowledge/principals.js";
import { settledStatus } from "../src/knowledge/status.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
const quiet = { warn() {}, error() {} };

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (token: string, method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(token),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });

const directories = () => {
  const config = loadConfig();
  return {
    sql: ctx.services.sql,
    redis: ctx.services.redis,
    keyring: ctx.services.keyring,
    identities: ctx.services.identities,
    cellId: config.cell.id,
    graph: config.msGraph,
    google: config.googleApis,
    log: quiet,
  };
};

const hr = { kind: "group" as const, system: "entra", id: "group-hr", name: "HR" };
const label = { system: "purview", id: "label-conf", name: "Confidential HR" };

/** An organisation whose connector reports documents with the permissions their source has. */
async function organisation() {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId;
  await ctx.services.sql`update tenants set knowledge_sources = true where id = ${tenantId}`;
  const token = `ck_${randomBytes(16).toString("hex")}`;
  const [connector] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_connectors (tenant_id, name, mode, connector_type, token_hash, token_prefix)
    values (${tenantId}, 'SharePoint', 'customer', 'academy.sharepoint', ${hashConnectorToken(token)}, ${token.slice(0, 7)}) returning id
  `;
  const [source] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${connector!.id}, 'Intranet', '{}') returning id
  `;
  const hrLead = await addUser(ctx.app, owner, "student");
  const doc = (id: string, title: string, access?: DocumentMetaInput["access"]): DocumentMetaInput => ({
    externalId: id,
    path: `/${title}`,
    title,
    etag: "1",
    restricted: access ? true : null,
    ...(access !== undefined ? { access } : {}),
  });
  const documents = [
    doc("a", "Salary bands", { readers: [hr] }),
    doc("b", "Holiday rules", { readers: [{ kind: "everyone", system: "org", id: "org" }] }),
    doc("c", "Dismissal cases", { readers: [hr], labels: [label] }),
    doc("d", "Canteen menu"),
    doc("e", "Lead handbook", {
      readers: [{ kind: "user", system: "entra", id: "oid-lead", email: hrLead.user.email.toUpperCase() }],
    }),
  ];
  const up = await ctx.app.inject({
    method: "POST",
    url: `/v1/connector/sources/${source!.id}/documents`,
    headers: { authorization: `Bearer ${token}` },
    payload: { documents },
  });
  expect(up.statusCode).toBe(200);
  const rows = await ctx.services.sql<
    { id: string; externalId: string }[]
  >`select id, external_id from knowledge_documents where source_id = ${source!.id}`;
  const ids = Object.fromEntries(rows.map((r) => [r.externalId, r.id])) as Record<"a" | "b" | "c" | "d" | "e", string>;
  for (const d of documents) {
    await ctx.services.intake.storeMarkdown(
      tenantId,
      ids[d.externalId as "a"],
      `# ${d.title}\n\nThe ${d.title.toLowerCase()} apply to everyone concerned.`,
      "en",
    );
  }
  await ctx.services
    .sql`update knowledge_documents set status = 'ready', analysed_at = now() where source_id = ${source!.id}`;
  return { owner, tenantId, token, sourceId: source!.id, ids, hrLead };
}

async function team(tenantId: string, name: string, members: AuthResponse[], group?: string) {
  const [t] = await ctx.services.sql<{ id: string }[]>`
    insert into teams (tenant_id, name, source, external_id) values (${tenantId}, ${name}, ${group ? "entra" : "manual"}, ${group ?? null}) returning id
  `;
  for (const m of members)
    await ctx.services
      .sql`insert into team_members (tenant_id, team_id, user_id) values (${tenantId}, ${t!.id}, ${m.user.id})`;
  return t!.id;
}

const readable = async (userId: string, docId: string, mode: "person" | "trainer" = "person") => {
  const [r] = await ctx.services.sql<{ ok: boolean }[]>`
    select ${mode === "person" ? ctx.services.sql`knowledge_person_can_read(${docId}, ${userId})` : ctx.services.sql`knowledge_trainer_can_read(${docId}, ${userId})`} as ok
  `;
  return r!.ok;
};
const titles = (r: KnowledgeSearchResult) => [...new Set(r.hits.map((h) => h.title))].sort();

describe("permissions from the sources", () => {
  it("let people read what their groups, address and labels allow", async () => {
    const { owner, tenantId, ids, hrLead } = await organisation();
    const hrPerson = await addUser(ctx.app, owner, "student");
    const outsider = await addUser(ctx.app, owner, "student");
    await team(tenantId, "HR", [hrPerson], "group-hr");
    for (const p of [hrPerson, outsider, hrLead]) await resolvePerson(directories(), tenantId, p.user.id);

    const access = (
      await call(owner.token, "GET", `/v1/admin/knowledge/people/${hrPerson.user.id}/access`)
    ).json() as KnowledgePersonAccess;
    expect(access.principals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "group", system: "entra", externalId: "group-hr", via: "team", name: "HR" }),
        expect.objectContaining({
          kind: "user",
          system: "email",
          externalId: hrPerson.user.email.toLowerCase(),
          via: "email",
        }),
      ]),
    );
    expect(access.resolvedAt).not.toBeNull();

    // HR reads the HR documents; everyone the open ones and those whose permissions are unknown.
    expect(await readable(hrPerson.user.id, ids.a)).toBe(true);
    expect(await readable(outsider.user.id, ids.a)).toBe(false);
    expect(await readable(outsider.user.id, ids.b)).toBe(true);
    expect(await readable(outsider.user.id, ids.d)).toBe(true);
    // A person named by address (in any case) reads it, others don't.
    expect(await readable(hrLead.user.id, ids.e)).toBe(true);
    expect(await readable(hrPerson.user.id, ids.e)).toBe(false);

    // A label restricts only once administrators say so; a team can be cleared for it.
    expect(await readable(hrPerson.user.id, ids.c)).toBe(true);
    const labels = (await call(owner.token, "GET", "/v1/admin/knowledge/principals?kind=label")).json()
      .principals as KnowledgePrincipalView[];
    expect(labels).toMatchObject([
      {
        kind: "label",
        system: "purview",
        externalId: "label-conf",
        name: "Confidential HR",
        accessRelevant: false,
        documents: 1,
      },
    ]);
    expect(
      (await call(owner.token, "PATCH", `/v1/admin/knowledge/principals/${labels[0]!.id}`, { accessRelevant: true }))
        .statusCode,
    ).toBe(200);
    expect(await readable(hrPerson.user.id, ids.c)).toBe(false);
    const cleared = await team(tenantId, "HR leads", [hrPerson]);
    expect(
      (await call(owner.token, "PATCH", `/v1/admin/knowledge/principals/${labels[0]!.id}`, { teamIds: [cleared] }))
        .statusCode,
    ).toBe(200);
    expect(await readable(hrPerson.user.id, ids.c)).toBe(true);
    expect(await readable(outsider.user.id, ids.c)).toBe(false);

    // The source's audience still applies on top.
    const [cls] = await ctx.services.sql<
      { id: string }[]
    >`insert into classes (tenant_id, name) values (${tenantId}, 'Pilot') returning id`;
    await ctx.services.sql`update knowledge_sources set audience_all = false where tenant_id = ${tenantId}`;
    await ctx.services
      .sql`insert into knowledge_source_classes (tenant_id, source_id, class_id) select ${tenantId}, id, ${cls!.id} from knowledge_sources where tenant_id = ${tenantId}`;
    expect(await readable(outsider.user.id, ids.b)).toBe(false);
  });

  it("show trainers what they may read, plus the areas administrators give them", async () => {
    const { owner, tenantId, ids } = await organisation();
    const trainer = await addUser(ctx.app, owner, "trainer");
    await resolvePerson(directories(), tenantId, trainer.user.id);
    const search = async (token: string) =>
      (await call(token, "GET", "/v1/knowledge/search?q=apply%20concerned&limit=50")).json() as KnowledgeSearchResult;

    expect(titles(await search(trainer.token))).toEqual(["Canteen menu", "Holiday rules"]);
    expect(titles(await search(owner.token))).toEqual([
      "Canteen menu",
      "Dismissal cases",
      "Holiday rules",
      "Lead handbook",
      "Salary bands",
    ]);

    // Responsible for HR: the HR documents too.
    const groups = (await call(owner.token, "GET", "/v1/admin/knowledge/principals?kind=group")).json()
      .principals as KnowledgePrincipalView[];
    const hrGroup = groups.find((g) => g.externalId === "group-hr")!;
    expect(hrGroup).toMatchObject({ system: "entra", name: "HR", documents: 2 });
    expect(
      (
        await call(owner.token, "PUT", `/v1/admin/knowledge/trainers/${trainer.user.id}/scope`, {
          all: false,
          principalIds: [hrGroup.id],
        })
      ).statusCode,
    ).toBe(200);
    expect(titles(await search(trainer.token))).toEqual([
      "Canteen menu",
      "Dismissal cases",
      "Holiday rules",
      "Salary bands",
    ]);
    expect(await readable(trainer.user.id, ids.a, "trainer")).toBe(true);
    expect(await readable(trainer.user.id, ids.a, "person")).toBe(false);
    const trainers = (await call(owner.token, "GET", "/v1/admin/knowledge/trainers")).json().trainers;
    expect(trainers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          userId: trainer.user.id,
          all: false,
          principals: [expect.objectContaining({ id: hrGroup.id })],
        }),
      ]),
    );

    // Responsible for everything.
    await call(owner.token, "PUT", `/v1/admin/knowledge/trainers/${trainer.user.id}/scope`, {
      all: true,
      principalIds: [],
    });
    expect(titles(await search(trainer.token))).toHaveLength(5);
    const counts = (
      await call(owner.token, "GET", `/v1/admin/knowledge/people/${trainer.user.id}/access`)
    ).json() as KnowledgePersonAccess;
    expect(counts).toMatchObject({ documents: 2, asTrainer: 5, total: 5 });

    // Only administrators manage access areas.
    expect((await call(trainer.token, "GET", "/v1/admin/knowledge/principals")).statusCode).toBe(403);
    expect(
      (await call(trainer.token, "PUT", `/v1/admin/knowledge/trainers/${trainer.user.id}/scope`, { all: true }))
        .statusCode,
    ).toBe(403);
  });

  it("keep permissions a connector leaves out, and forget them when it says it can't tell", async () => {
    const { owner, token, sourceId, ids } = await organisation();
    const detail = async () =>
      (await call(owner.token, "GET", `/v1/admin/knowledge/documents/${ids.a}`)).json().document.access;
    expect(await detail()).toEqual({
      known: true,
      readers: [{ kind: "group", system: "entra", name: "HR" }],
      labels: [],
    });
    const send = (access?: null) =>
      ctx.app.inject({
        method: "POST",
        url: `/v1/connector/sources/${sourceId}/documents`,
        headers: { authorization: `Bearer ${token}` },
        payload: {
          documents: [
            {
              externalId: "a",
              path: "/Salary bands",
              title: "Salary bands",
              etag: "1",
              ...(access === null ? { access: null } : {}),
            },
          ],
        },
      });
    await send();
    expect((await detail()).known).toBe(true);
    await send(null);
    expect(await detail()).toEqual({ known: false, readers: [], labels: [] });
  });

  it("send restricted documents to review only when the source doesn't say who may read them", () => {
    const base = { personalData: false, sensitivity: "internal" as const, decision: null };
    expect(settledStatus({ ...base, restricted: true })).toBe("review");
    expect(settledStatus({ ...base, restricted: true, accessKnown: true })).toBe("ready");
    expect(settledStatus({ ...base, sensitivity: "confidential", restricted: true, accessKnown: true })).toBe("review");
  });
});

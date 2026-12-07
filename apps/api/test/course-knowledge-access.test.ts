import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseKnowledgeAudience, DocumentMetaInput } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { hashConnectorToken } from "../src/knowledge/connectors.js";
import { draftedFromKnowledge } from "./knowledge-draft.js";
import { withTenant } from "../src/db/client.js";
import { resolvePerson } from "../src/knowledge/principals.js";
import { reconcile } from "../src/modules/teams/records.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
const quiet = { info() {}, warn() {}, error() {} };

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (token: string, method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) =>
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

async function team(tenantId: string, name: string, members: AuthResponse[], group?: string) {
  const [t] = await ctx.services.sql<{ id: string }[]>`
    insert into teams (tenant_id, name, source, external_id) values (${tenantId}, ${name}, ${group ? "entra" : "manual"}, ${group ?? null}) returning id
  `;
  for (const m of members)
    await ctx.services
      .sql`insert into team_members (tenant_id, team_id, user_id) values (${tenantId}, ${t!.id}, ${m.user.id})`;
  return t!.id;
}

/** An organisation whose HR documents only HR may read, and whose holiday rules everyone may. */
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
  const documents: DocumentMetaInput[] = [
    {
      externalId: "hr",
      path: "/Salary bands",
      title: "Salary bands",
      etag: "1",
      access: { readers: [{ kind: "group", system: "entra", id: "group-hr", name: "HR" }] },
    },
    {
      externalId: "all",
      path: "/Holiday rules",
      title: "Holiday rules",
      etag: "1",
      access: { readers: [{ kind: "everyone", system: "org", id: "org" }] },
    },
  ];
  await ctx.app.inject({
    method: "POST",
    url: `/v1/connector/sources/${source!.id}/documents`,
    headers: { authorization: `Bearer ${token}` },
    payload: { documents },
  });
  const rows = await ctx.services.sql<
    { id: string; externalId: string }[]
  >`select id, external_id from knowledge_documents where source_id = ${source!.id}`;
  const ids = Object.fromEntries(rows.map((r) => [r.externalId, r.id])) as Record<"hr" | "all", string>;
  for (const d of documents)
    await ctx.services.intake.storeMarkdown(
      tenantId,
      ids[d.externalId as "hr"],
      `# ${d.title}\n\nThe ${d.title.toLowerCase()} for staff.`,
      "en",
    );
  await ctx.services
    .sql`update knowledge_documents set status = 'ready', analysed_at = now() where source_id = ${source!.id}`;
  const [topic] = await ctx.services.sql<
    { id: string }[]
  >`insert into knowledge_topics (tenant_id, name, status) values (${tenantId}, 'People', 'confirmed') returning id`;
  for (const id of Object.values(ids))
    await ctx.services
      .sql`insert into knowledge_document_topics (tenant_id, document_id, topic_id) values (${tenantId}, ${id}, ${topic!.id})`;

  const trainer = await addUser(ctx.app, owner, "trainer");
  await ctx.services
    .sql`insert into knowledge_trainer_scopes (tenant_id, user_id, all_knowledge) values (${tenantId}, ${trainer.user.id}, true)`;
  const hrPerson = await addUser(ctx.app, owner, "student");
  const outsider = await addUser(ctx.app, owner, "student");
  const hrTeam = await team(tenantId, "HR", [hrPerson], "group-hr");
  for (const p of [owner, trainer, hrPerson, outsider]) await resolvePerson(directories(), tenantId, p.user.id);
  return { owner, tenantId, trainer, hrPerson, outsider, hrTeam, topicId: topic!.id, ids };
}

async function draft(trainer: AuthResponse, body: { topicIds?: string[]; documentIds?: string[] }) {
  return draftedFromKnowledge(ctx, trainer, body);
}

describe("courses drafted from knowledge carry its permissions", () => {
  it("show who could take them, and refuse to give them to anyone else", async () => {
    const { trainer, tenantId, hrPerson, outsider, hrTeam, topicId } = await organisation();

    // Before drafting: only HR may read everything the course would stand on.
    const preview = (
      await call(trainer.token, "POST", "/v1/knowledge/course-audience", { topicIds: [topicId] })
    ).json() as CourseKnowledgeAudience;
    expect(preview).toMatchObject({ openToAll: false, people: 1 });
    expect(preview.documents.find((d) => d.title === "Salary bands")).toMatchObject({
      known: true,
      readers: [{ kind: "group", system: "entra", name: "HR" }],
    });

    const courseId = await draft(trainer, { topicIds: [topicId] });
    const [course] = await ctx.services.sql<{ access: string }[]>`select access from courses where id = ${courseId}`;
    expect(course!.access).toBe("restricted");
    const audience = (
      await call(trainer.token, "GET", `/v1/courses/${courseId}/knowledge-audience`)
    ).json() as CourseKnowledgeAudience;
    expect(audience).toMatchObject({ openToAll: false, people: 1 });

    // Not to the whole organisation, nor to people who may not read the sources.
    expect(
      (await call(trainer.token, "PATCH", `/v1/courses/${courseId}/settings`, { access: "organisation" })).json().error,
    ).toBe("knowledge_restricted");
    const refused = await call(trainer.token, "POST", `/v1/courses/${courseId}/assign`, {
      userIds: [hrPerson.user.id, outsider.user.id],
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: "knowledge_access_missing", people: [{ id: outsider.user.id }] });
    expect(
      (await call(trainer.token, "POST", `/v1/courses/${courseId}/assign`, { userIds: [hrPerson.user.id] })).statusCode,
    ).toBe(200);
    const [mixed] = await ctx.services.sql<
      { id: string }[]
    >`insert into classes (tenant_id, name) values (${tenantId}, 'Mixed') returning id`;
    for (const p of [hrPerson, outsider])
      await ctx.services
        .sql`insert into class_members (tenant_id, class_id, user_id, role) values (${tenantId}, ${mixed!.id}, ${p.user.id}, 'learner')`;
    expect(
      (await call(trainer.token, "POST", `/v1/courses/${courseId}/assign`, { classId: mixed!.id })).json().error,
    ).toBe("knowledge_access_missing");

    // At runtime too: someone who leaves HR loses the course.
    await call(trainer.token, "POST", `/v1/courses/${courseId}/publish`);
    const access = async () =>
      (await ctx.services.sql<{ ok: boolean }[]>`select course_access(${courseId}, ${hrPerson.user.id}) as ok`)[0]!.ok;
    expect(await access()).toBe(true);
    await ctx.services.sql`delete from team_members where team_id = ${hrTeam} and user_id = ${hrPerson.user.id}`;
    await resolvePerson(directories(), tenantId, hrPerson.user.id);
    expect(await access()).toBe(false);
  });

  it("let courses everyone may read go to the whole organisation", async () => {
    const { trainer, ids } = await organisation();
    const courseId = await draft(trainer, { documentIds: [ids.all] });
    const audience = (
      await call(trainer.token, "GET", `/v1/courses/${courseId}/knowledge-audience`)
    ).json() as CourseKnowledgeAudience;
    expect(audience.openToAll).toBe(true);
    expect(audience.people).toBe(audience.total);
    expect(
      (await call(trainer.token, "PATCH", `/v1/courses/${courseId}/settings`, { access: "organisation" })).statusCode,
    ).toBe(200);
  });

  it("refuse a team requirement when a member may not read the sources", async () => {
    const { owner, tenantId, trainer, outsider, hrTeam, topicId } = await organisation();
    const courseId = await draft(trainer, { topicIds: [topicId] });
    const requirement = (teamId: string) =>
      call(owner.token, "POST", `/v1/teams/${teamId}/requirements`, { courseId, kind: "mandatory", dueDays: 30 });
    expect((await requirement(hrTeam)).statusCode).toBe(201);
    const others = await team(tenantId, "Sales", [outsider]);
    const refused = await requirement(others);
    expect(refused.json()).toMatchObject({ error: "knowledge_access_missing", people: [{ id: outsider.user.id }] });

    // Someone who joins the team later (here: from the directory) without the permission gets no training round.
    await withTenant(ctx.services.sql, { tenantId }, async (tx) => {
      await tx`insert into team_members (tenant_id, team_id, user_id) values (${tenantId}, ${hrTeam}, ${outsider.user.id})`;
      await reconcile(tx, tenantId, { userId: outsider.user.id });
    });
    const rounds = await ctx.services.sql<{ userId: string }[]>`
      select r.user_id from training_records r join training_requirements q on q.id = r.requirement_id where q.course_id = ${courseId} and r.status = 'open'
    `;
    expect(rounds.map((r) => r.userId)).not.toContain(outsider.user.id);
    expect(rounds).toHaveLength(1);
  });
});

import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  aiPurposeSource,
  aiTaskUse,
  type AiConnectionView,
  type AiPurpose,
  type AuthResponse,
  type DocumentMetaInput,
} from "@academy/contracts";
import { reindexCourse } from "../src/ai/knowledge.js";
import { FakeProvider } from "../src/ai/fake.js";
import type { LlmProvider, TutorRequest } from "../src/ai/provider.js";
import { withTenant } from "../src/db/client.js";
import { storeAccess } from "../src/knowledge/access.js";
import { hashConnectorToken } from "../src/knowledge/connectors.js";
import { resolvePerson } from "../src/knowledge/principals.js";
import { loadConfig } from "../src/config.js";
import {
  WITHDRAWN_TEXT,
  WITHHELD_ANSWER,
  answerPurpose,
  type SealedRefs,
} from "../src/modules/mentor/history-access.js";
import { addUser, bearer, createTestApp, offerAiToLearners, signup, type TestContext } from "./helpers.js";

// Rights hold for the conversation too (ADR 0509, test class ACL-02 of the quality strategy of 30.11.2026).
let ctx: TestContext;
const calls: TutorRequest[] = [];
const purposes: string[] = [];
class SpyProvider extends FakeProvider {
  override async streamTutor(
    req: TutorRequest,
    onText: (d: string) => void,
    onCitation: Parameters<LlmProvider["streamTutor"]>[2],
  ) {
    calls.push(structuredClone({ ...req, signal: undefined }));
    return super.streamTutor(req, onText, onCitation);
  }
}
const quiet = { warn() {}, error() {} };

beforeAll(async () => {
  ctx = await createTestApp();
  ctx.services.ai.llm.fallback = new SpyProvider();
  const forTenant = ctx.services.ai.llm.forTenant.bind(ctx.services.ai.llm);
  ctx.services.ai.llm.forTenant = (tenantId, purpose) => {
    purposes.push(purpose ?? "chat.default");
    return forTenant(tenantId, purpose);
  };
}, 60_000);
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

const QUESTION = "When are salary bands reviewed and how much leave is there?";

/** An organisation whose salary bands only HR may read, and whose holiday rules everyone may. */
async function organisation() {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId;
  await ctx.services.sql`update tenants set knowledge_sources = true where id = ${tenantId}`;
  await offerAiToLearners(ctx.app, owner);
  const token = `ck_${randomBytes(16).toString("hex")}`;
  const [connector] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_connectors (tenant_id, name, mode, connector_type, token_hash, token_prefix)
    values (${tenantId}, 'SharePoint', 'customer', 'academy.sharepoint', ${hashConnectorToken(token)}, ${token.slice(0, 7)}) returning id
  `;
  const [source] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${connector!.id}, 'Intranet', '{}') returning id
  `;
  const documents: (DocumentMetaInput & { text: string })[] = [
    {
      externalId: "hr",
      path: "/Salary bands",
      title: "Salary bands",
      etag: "1",
      text: "Salary bands and leave are reviewed every April by HR.",
      access: { readers: [{ kind: "group", system: "entra", id: "group-hr" }] },
    },
    {
      externalId: "all",
      path: "/Holiday rules",
      title: "Holiday rules",
      etag: "1",
      text: "Holiday rules: staff take 30 days of leave a year.",
      access: { readers: [{ kind: "everyone", system: "org", id: "org" }] },
    },
  ];
  await ctx.app.inject({
    method: "POST",
    url: `/v1/connector/sources/${source!.id}/documents`,
    headers: { authorization: `Bearer ${token}` },
    payload: { documents: documents.map(({ text: _text, ...d }) => d) },
  });
  const rows = await ctx.services.sql<
    { id: string; externalId: string }[]
  >`select id, external_id from knowledge_documents where source_id = ${source!.id}`;
  const idOf = (externalId: string) => rows.find((r) => r.externalId === externalId)!.id;
  for (const d of documents)
    await ctx.services.intake.storeMarkdown(tenantId, idOf(d.externalId), `# ${d.title}\n\n${d.text}`, "en");
  await ctx.services
    .sql`update knowledge_documents set status = 'ready', analysed_at = now() where source_id = ${source!.id}`;
  const hrPerson = await addUser(ctx.app, owner, "trainer");
  const [team] = await ctx.services.sql<
    { id: string }[]
  >`insert into teams (tenant_id, name, source, external_id) values (${tenantId}, 'HR', 'entra', 'group-hr') returning id`;
  await ctx.services
    .sql`insert into team_members (tenant_id, team_id, user_id) values (${tenantId}, ${team!.id}, ${hrPerson.user.id})`;
  const config = loadConfig();
  await resolvePerson(
    {
      sql: ctx.services.sql,
      redis: ctx.services.redis,
      keyring: ctx.services.keyring,
      identities: ctx.services.identities,
      cellId: config.cell.id,
      graph: config.msGraph,
      google: config.googleApis,
      log: quiet,
    },
    tenantId,
    hrPerson.user.id,
  );
  return { tenantId, hrPerson, salaryBands: idOf("hr"), holidays: idOf("all") };
}

async function ask(u: AuthResponse, conversationId: string, text: string) {
  const before = calls.length;
  const res = await call(u, "POST", `/v1/mentor/conversations/${conversationId}/messages`, { text });
  expect(res.statusCode).toBe(200);
  expect(calls.length).toBe(before + 1);
  return calls.at(-1)!;
}

const start = async (u: AuthResponse) =>
  (await call(u, "POST", "/v1/mentor/conversations", { scope: "knowledge" })).json().conversation.id as string;

/** The sealed record of a conversation's user turns: the passages that went to the provider. */
async function records(tenantId: string, userId: string, conversationId: string) {
  return withTenant(ctx.services.sql, { tenantId, userId }, async (tx) => {
    const rows = await tx<{ sealedRefs: unknown }[]>`
      select sealed_refs from mentor_messages where conversation_id = ${conversationId} and role = 'user' order by seq`;
    return Promise.all(
      rows.map((r) =>
        ctx.services.personKeys.openJson<SealedRefs>(
          tx,
          { tenantId, userId, field: "mentor_messages.sealed_refs" },
          r.sealedRefs,
        ),
      ),
    );
  });
}

describe("rights in the conversation (ADR 0509)", () => {
  it("sends a passage the person may no longer read, and the answer that cited it, to no provider", async () => {
    const { tenantId, hrPerson, salaryBands, holidays } = await organisation();
    const conversation = await start(hrPerson);
    const first = await ask(hrPerson, conversation, QUESTION);
    expect(JSON.stringify(first.turn)).toContain("April");

    // The source now says only finance may read the salary bands.
    await withTenant(ctx.services.sql, { tenantId }, (tx) =>
      storeAccess(tx, tenantId, [
        {
          documentId: salaryBands,
          access: { readers: [{ kind: "group", system: "entra", id: "group-finance" }], labels: [] },
        },
      ]),
    );
    const next = await ask(hrPerson, conversation, "And how much leave is there?");
    const sent = JSON.stringify({ history: next.history, turn: next.turn });
    expect(sent).not.toContain("April");
    expect(sent).toContain(WITHDRAWN_TEXT);
    expect(sent).toContain(WITHHELD_ANSWER);
    // What the person may still read goes on as before.
    expect(JSON.stringify(next.history)).toContain("30 days");
    // The search results keep their count, so later citation indexes still match.
    const results = (h: TutorRequest) =>
      h.history.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "search_result");
    expect(results(next).length).toBe(first.turn.filter((b) => b.type === "search_result").length);

    // Each turn keeps which passages went: its own, those sent again, those withheld.
    const [one, two] = await records(tenantId, hrPerson.user.id, conversation);
    const of = (documentId: string) => one!.passages!.filter((p) => p.documentId === documentId).map((p) => p.chunkId);
    const salary = of(salaryBands);
    const holiday = of(holidays);
    expect(salary.length).toBeGreaterThan(0);
    expect(holiday.length).toBeGreaterThan(0);
    const [row] = await ctx.services.sql<{ known: number }[]>`
      select count(*)::int as known from knowledge_document_chunks where id = any(${[...salary, ...holiday]}::bigint[])`;
    expect(row!.known).toBe(salary.length + holiday.length);
    expect(one!.passages!.every((p) => p.live === false)).toBe(true);
    expect(two!.withheld).toEqual(salary);
    expect(two!.replayed).toEqual(holiday);
    expect(two!.passages!.map((p) => p.chunkId)).not.toContain(salary[0]);
  });

  it("keeps the passages while the person may read them, and withdraws those no longer ready", async () => {
    const { tenantId, hrPerson, salaryBands } = await organisation();
    const conversation = await start(hrPerson);
    await ask(hrPerson, conversation, QUESTION);
    const kept = await ask(hrPerson, conversation, "And the leave?");
    expect(JSON.stringify(kept.history)).toContain("April");
    expect(JSON.stringify(kept.history)).not.toContain(WITHDRAWN_TEXT);
    expect(JSON.stringify(kept.history)).not.toContain(WITHHELD_ANSWER);

    await ctx.services.sql`update knowledge_documents set status = 'failed' where id = ${salaryBands}`;
    const gone = await ask(hrPerson, conversation, "Anything else about leave?");
    expect(JSON.stringify(gone)).not.toContain("April");
    expect(JSON.stringify(gone.history)).toContain(WITHDRAWN_TEXT);
    const refs = await records(tenantId, hrPerson.user.id, conversation);
    expect(refs[2]!.withheld!.length).toBeGreaterThan(0);
  });

  it("answers questions about the knowledge on their own task, the companion's while it has none", async () => {
    expect(answerPurpose("knowledge")).toBe("chat.knowledge_answer");
    expect(answerPurpose("courses")).toBe("chat.companion");
    const source = (has: AiPurpose[]) => aiPurposeSource("chat.knowledge_answer", (p) => has.includes(p));
    expect(source(["chat.knowledge_answer", "chat.companion"])).toBe("chat.knowledge_answer");
    expect(source(["chat.companion", "chat.default"])).toBe("chat.companion");
    expect(source(["chat.default"])).toBe("chat.default");

    const { hrPerson } = await organisation();
    purposes.length = 0;
    await ask(hrPerson, await start(hrPerson), QUESTION);
    expect(purposes).toContain("chat.knowledge_answer");
  });
});

describe("the protection mode and course passages (ADR 0513)", () => {
  it("answers questions about the knowledge in the protection mode only on a provider of their own", async () => {
    const { tenantId, hrPerson } = await organisation();
    await ctx.services.sql`update tenants set knowledge_protection = 'on' where id = ${tenantId}`;
    const before = calls.length;
    const res = await call(hrPerson, "POST", `/v1/mentor/conversations/${await start(hrPerson)}/messages`, {
      text: QUESTION,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("knowledge_protection_provider");
    expect(calls.length).toBe(before);

    // The set-up says so: the task takes nothing over from the companion or Standard.
    const connection = {
      id: "c1",
      name: "Cloud",
      vendor: "anthropic",
      models: { standard: { id: "m1", connectionId: "c1", role: "standard", kind: "chat", model: "any" } },
    } as unknown as AiConnectionView;
    const setup = { connections: [connection], routes: { "chat.companion": ["c1"] }, efforts: {} };
    expect(aiTaskUse(setup, "chat.knowledge_answer")?.via).toBe("inherited");
    expect(aiTaskUse({ ...setup, knowledgeProtection: true }, "chat.knowledge_answer")).toBeNull();
    const own = { ...setup, routes: { ...setup.routes, "chat.knowledge_answer": ["c1"] }, knowledgeProtection: true };
    expect(aiTaskUse(own, "chat.knowledge_answer")?.via).toBe("own");
  });

  it("sends a course passage the person may no longer open, and the answer that cited it, to no provider", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    await offerAiToLearners(ctx.app, owner);
    const c = (
      await call(owner, "POST", "/v1/courses", { title: "Kubernetes Networking", summary: "Pods and Services." })
    ).json().course;
    const m = (await call(owner, "POST", `/v1/courses/${c.id}/modules`, { title: "Basics" })).json().module;
    await call(owner, "POST", `/v1/modules/${m.id}/learning-objects`, {
      type: "reading",
      title: "Services explained",
      content: { body: "A Service gives a set of pods a stable virtual IP inside the cluster." },
    });
    await call(owner, "POST", `/v1/courses/${c.id}/publish`);
    await reindexCourse(ctx.services.sql, owner.user.tenantId, c.id);

    const conversation = (await call(learner, "POST", "/v1/mentor/conversations", {})).json().conversation.id as string;
    const first = await ask(learner, conversation, "What gives pods a fixed address?");
    expect(JSON.stringify(first.turn)).toContain("stable virtual IP");
    const kept = await ask(learner, conversation, "And inside the cluster?");
    expect(JSON.stringify(kept.history)).toContain("stable virtual IP");
    expect(JSON.stringify(kept.history)).not.toContain(WITHDRAWN_TEXT);

    await ctx.services.sql`update courses set status = 'archived' where id = ${c.id}`;
    const gone = await ask(learner, conversation, "Tell me more about services.");
    expect(JSON.stringify(gone)).not.toContain("stable virtual IP");
    expect(JSON.stringify(gone.history)).toContain(WITHDRAWN_TEXT);
    expect(JSON.stringify(gone.history)).toContain(WITHHELD_ANSWER);
  });
});

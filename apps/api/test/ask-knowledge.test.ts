import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  DocumentMetaInput,
  KnowledgeSearchHit,
  MentorCitation,
  MentorStreamEvent,
} from "@academy/contracts";
import { RULES } from "../src/ai/prompts.js";
import { botPlace, markdown } from "../src/bot/ask.js";
import { loadConfig } from "../src/config.js";
import { PARTIAL_NOTE, knowledgeSource, placeText } from "../src/modules/mentor/knowledge-sources.js";
import { hashConnectorToken } from "../src/knowledge/connectors.js";
import { resolvePerson } from "../src/knowledge/principals.js";
import { addUser, bearer, createTestApp, offerAiToLearners, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
const quiet = { warn() {}, error() {} };

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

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

/** Sends a message and reads the streamed answer's citations. */
async function ask(u: AuthResponse, conversationId: string, text: string) {
  const res = await call(u, "POST", `/v1/mentor/conversations/${conversationId}/messages`, { text });
  const events = res.body
    .split("\n\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent);
  const done = events.find((e): e is Extract<MentorStreamEvent, { type: "done" }> => e.type === "done");
  return { status: res.statusCode, citations: done?.message.citations ?? [] };
}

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
  for (const d of documents) {
    await ctx.services.intake.storeMarkdown(
      tenantId,
      rows.find((r) => r.externalId === d.externalId)!.id,
      `# ${d.title}\n\n${d.text}`,
      "en",
    );
  }
  await ctx.services
    .sql`update knowledge_documents set status = 'ready', analysed_at = now() where source_id = ${source!.id}`;
  const hrPerson = await addUser(ctx.app, owner, "student");
  const outsider = await addUser(ctx.app, owner, "student");
  const [team] = await ctx.services.sql<
    { id: string }[]
  >`insert into teams (tenant_id, name, source, external_id) values (${tenantId}, 'HR', 'entra', 'group-hr') returning id`;
  await ctx.services
    .sql`insert into team_members (tenant_id, team_id, user_id) values (${tenantId}, ${team!.id}, ${hrPerson.user.id})`;
  for (const p of [hrPerson, outsider]) await resolvePerson(directories(), tenantId, p.user.id);
  return { owner, tenantId, hrPerson, outsider };
}

const titles = (citations: MentorCitation[]) => [...new Set(citations.map((c) => c.title.split(" — ")[0]))].sort();

describe("asking the company's knowledge", () => {
  it("is offered to learners when the organisation says so, and answers only from what each may read", async () => {
    const { owner, hrPerson, outsider } = await organisation();
    const features = async (u: AuthResponse) => (await call(u, "GET", "/v1/me/features")).json();
    expect((await features(outsider)).askKnowledge).toBe(false);
    expect((await call(outsider, "POST", "/v1/mentor/conversations", { scope: "knowledge" })).json().error).toBe(
      "knowledge_not_offered",
    );

    expect((await call(owner, "PUT", "/v1/admin/knowledge-for-learners", { enabled: true })).json()).toEqual({
      enabled: true,
    });
    expect((await features(outsider)).askKnowledge).toBe(true);
    expect(
      (
        await call(outsider, "POST", "/v1/mentor/conversations", {
          scope: "knowledge",
          courseId: "00000000-0000-4000-8000-000000000000",
        })
      ).statusCode,
    ).toBe(400);

    const start = async (u: AuthResponse) => {
      const res = await call(u, "POST", "/v1/mentor/conversations", { scope: "knowledge" });
      expect(res.json().conversation.scope).toBe("knowledge");
      return res.json().conversation.id as string;
    };
    const outsiderAnswer = await ask(
      outsider,
      await start(outsider),
      "When are salary bands reviewed and how much leave is there?",
    );
    expect(outsiderAnswer.status).toBe(200);
    expect(titles(outsiderAnswer.citations)).toEqual(["Holiday rules"]);
    expect(outsiderAnswer.citations[0]).toMatchObject({ kind: "document", courseId: null, link: null });

    const conversation = await start(hrPerson);
    const hrAnswer = await ask(hrPerson, conversation, "When are salary bands reviewed and how much leave is there?");
    expect(titles(hrAnswer.citations)).toEqual(["Holiday rules", "Salary bands"]);

    // What the passages say is sealed at rest; the conversation still shows the citations.
    const stored = await ctx.services.sql<
      { role: string; citations: unknown[]; sources: unknown[]; sealedRefs: unknown }[]
    >`
      select role, citations, sources, sealed_refs from mentor_messages where conversation_id = ${conversation} order by seq
    `;
    expect(stored.every((m) => m.citations.length === 0 && m.sources.length === 0 && m.sealedRefs !== null)).toBe(true);
    expect(JSON.stringify(stored)).not.toContain("April");
    const shown = (await call(hrPerson, "GET", `/v1/mentor/conversations/${conversation}`)).json().conversation;
    expect(titles(shown.messages[1].citations)).toEqual(["Holiday rules", "Salary bands"]);
    // A follow-up in the same conversation counts the earlier sources in.
    expect((await ask(hrPerson, conversation, "And the leave?")).status).toBe(200);
  });

  it("is always offered to staff, and never where knowledge sources are off", async () => {
    const { owner } = await organisation();
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await call(trainer, "GET", "/v1/me/features")).json().askKnowledge).toBe(true);
    const other = await signup(ctx.app);
    expect((await call(other, "GET", "/v1/me/features")).json().askKnowledge).toBe(false);
    expect((await call(other, "POST", "/v1/mentor/conversations", { scope: "knowledge" })).json().error).toBe(
      "knowledge_not_offered",
    );
    expect((await call(other, "PUT", "/v1/admin/knowledge-for-learners", { enabled: true })).json().error).toBe(
      "knowledge_disabled",
    );
  });
});

describe("where a cited passage stands (ADR 0533)", () => {
  it("tells the model the place and that a document was read in part, and gives both to the citation", async () => {
    const { owner, tenantId } = await organisation();
    const [doc] = await ctx.services.sql<{ id: string }[]>`
      select id from knowledge_documents where tenant_id = ${tenantId} and title = 'Holiday rules'
    `;
    // The holiday rules stand on page 4 of a PDF that was read only in part (as the intake marks it, ADR 0511).
    await ctx.services.sql`
      update knowledge_document_chunks set location = '{"pages": [4, 4]}'::jsonb where document_id = ${doc!.id}
    `;
    await ctx.services.sql`
      update knowledge_documents set read_gaps = '[{"reason": "pages_without_text", "count": 2}]'::jsonb
      where id = ${doc!.id}
    `;
    const res = await call(owner, "POST", "/v1/mentor/conversations", { scope: "knowledge" });
    const conversation = res.json().conversation.id as string;
    const answer = await ask(owner, conversation, "How much leave is there, and when are salary bands reviewed?");
    expect(answer.status).toBe(200);
    const holiday = answer.citations.find((c) => c.title.startsWith("Holiday rules"));
    const salary = answer.citations.find((c) => c.title.startsWith("Salary bands"));
    expect(holiday).toMatchObject({ kind: "document", location: { pages: [4, 4] }, partial: true });
    expect(salary).toMatchObject({ kind: "document", location: null, partial: false });
    // The title shown stays the document's; the place is shown by the app in the person's language.
    expect(holiday!.title).not.toContain("page");
    // Kept with the conversation (sealed) and shown again as it was.
    const shown = (await call(owner, "GET", `/v1/mentor/conversations/${conversation}`)).json().conversation;
    expect(
      (shown.messages[1].citations as MentorCitation[]).find((c) => c.title.startsWith("Holiday rules")),
    ).toMatchObject({ location: { pages: [4, 4] }, partial: true });
  });

  it("names the place in the source the model reads, and says when a document was read in part", () => {
    const hit = {
      documentId: "d1",
      chunkId: "c1",
      title: "Price list",
      heading: "Pumps",
      text: "Pump P2: 120 EUR",
      link: null,
    } as unknown as KnowledgeSearchHit;
    expect(knowledgeSource(hit).title).toBe("Price list — Pumps");
    expect(knowledgeSource({ ...hit, location: { sheet: "Prices", rows: [2, 7] }, partial: true }).title).toBe(
      `Price list — Pumps (sheet “Prices”, rows 2–7; ${PARTIAL_NOTE})`,
    );
    expect(placeText({ pages: [1, 5] })).toBe("pages 1–5");
    expect(placeText({ pages: [4, 4] })).toBe("page 4");
    expect(placeText({ slide: 3 })).toBe("slide 3");
    expect(placeText({ sheet: "A", rows: [7, 7] })).toBe("sheet “A”, row 7");
    expect(placeText({ sheet: "a\n<b>" })).toBe("sheet “a b ”");
    expect(placeText(null)).toBeNull();
    // The rule that goes with it, in every prompt with knowledge.
    expect(RULES.uncertainty).toContain("read in part");
  });

  it("lists the places of a document's cited passages in the bot's answer, in the person's language", () => {
    const answer = {
      text: "30 days.",
      ai: true,
      sources: [
        {
          title: "Holiday rules",
          link: "https://intranet.example/holiday",
          places: [{ pages: [4, 4] as [number, number] }, { pages: [6, 7] as [number, number] }],
          partial: true,
        },
        { title: "Prices", link: null, places: [{ sheet: "Pumps", rows: [2, 2] as [number, number] }, { slide: 3 }] },
        { title: "Salary bands", link: null },
      ],
    };
    const de = markdown(answer, "de");
    expect(de).toContain("- [Holiday rules](https://intranet.example/holiday) (S. 4; S. 6–7; teilweise gelesen)");
    expect(de).toContain("- Prices (Blatt „Pumps“, Zeile 2; Folie 3)");
    expect(de).toContain("- Salary bands\n");
    expect(markdown(answer, "en")).toContain("(p. 4; pp. 6–7; read in part)");
    expect(botPlace("fr", { sheet: "[x](y)", rows: [2, 3] })).toBe("feuille « x y », lignes 2–3");
  });
});

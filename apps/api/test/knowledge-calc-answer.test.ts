import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, DocumentMetaInput, MentorStreamEvent } from "@academy/contracts";
import { FakeProvider } from "../src/ai/fake.js";
import { RULES } from "../src/ai/prompts.js";
import { answer as botAnswer } from "../src/bot/ask.js";
import type { LlmProvider, TutorRequest, TutorResult } from "../src/ai/provider.js";
import { hashConnectorToken } from "../src/knowledge/connectors.js";
import { dayText } from "../src/knowledge/calc/render.js";
import { calcFor } from "../src/modules/mentor/answer-calc.js";
import { loadConfig } from "../src/config.js";
import { addUser, bearer, createTestApp, offerAiToLearners, signup, type TestContext } from "./helpers.js";
import { atInstant } from "./time.js";

/**
 * Calculations in answers from the knowledge through the route (ADR 0542; quality strategy rule 4, FACT-01
 * to FACT-03): what the model is told, what is shown, stored and replayed, and the note on figures without
 * ground. The model is scripted: these check what the server does with any model's text, on any route.
 * Made-up development cases of a laboratory, not the withheld test set B.
 */
let ctx: TestContext;
const calls: TutorRequest[] = [];
let next = "";
class ScriptedProvider extends FakeProvider {
  override async streamTutor(
    req: TutorRequest,
    onText: (d: string) => void,
    _onCitation: Parameters<LlmProvider["streamTutor"]>[2],
  ): Promise<TutorResult> {
    calls.push(structuredClone({ ...req, signal: undefined }));
    const base = await super.streamTutor(
      req,
      () => {},
      () => {},
    );
    // In two pieces, the cut inside a calculation: the server holds it back until it is whole.
    const cut = next.indexOf("{{calc") >= 0 ? next.indexOf("{{calc") + 4 : next.length;
    onText(next.slice(0, cut));
    onText(next.slice(cut));
    return { ...base, text: next, citations: [], content: [{ type: "text", text: next }] as never };
  }
}

beforeAll(async () => {
  ctx = await createTestApp();
  ctx.services.ai.llm.fallback = new ScriptedProvider();
}, 60_000);
afterAll(() => ctx.close());

/** Wednesday, 2 December 2026, 18:40 in Paris (fixed clock: every "today" of these tests). */
const NOW = "2026-12-02T17:40:00Z";

const call = (u: AuthResponse, method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    headers: { ...bearer(u.token), "accept-language": "de" },
    ...(payload ? { payload } : {}),
  });

/** An organisation whose laboratory rules everyone may read; `text`: what they say. */
async function organisation(text: string) {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId;
  await ctx.services.sql`update tenants set knowledge_sources = true where id = ${tenantId}`;
  await offerAiToLearners(ctx.app, owner);
  const token = `ck_${randomBytes(16).toString("hex")}`;
  const [connector] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_connectors (tenant_id, name, mode, connector_type, token_hash, token_prefix)
    values (${tenantId}, 'SharePoint', 'customer', 'academy.sharepoint', ${hashConnectorToken(token)}, ${token.slice(0, 7)}) returning id
  `;
  // fixed clock: no sync runs in this test; the source only carries the document
  const [source] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${connector!.id}, 'Intranet', '{}') returning id
  `;
  const doc: DocumentMetaInput = {
    externalId: "samples",
    path: "/Labor",
    title: "Probenannahme",
    etag: "1",
    access: { readers: [{ kind: "everyone", system: "org", id: "org" }] },
  };
  await ctx.app.inject({
    method: "POST",
    url: `/v1/connector/sources/${source!.id}/documents`,
    headers: { authorization: `Bearer ${token}` },
    payload: { documents: [doc] },
  });
  const [row] = await ctx.services.sql<{ id: string }[]>`
    select id from knowledge_documents where source_id = ${source!.id}`;
  /** The document's text, read in again (as a changed file is). */
  const write = async (body: string) => {
    await ctx.services.intake.storeMarkdown(tenantId, row!.id, `# Probenannahme\n\n${body}`, "de");
    await ctx.services.sql`update knowledge_documents set status = 'ready', analysed_at = now() where id = ${row!.id}`;
  };
  await write(text);
  const person = await addUser(ctx.app, owner, "trainer");
  return { person, tenantId, write };
}

const start = async (u: AuthResponse) =>
  (await call(u, "POST", "/v1/mentor/conversations", { scope: "knowledge" })).json().conversation.id as string;

/** Asks at the fixed time, with the model answering `answer`. */
async function ask(u: AuthResponse, conversationId: string, text: string, answer: string) {
  next = answer;
  const res = await atInstant(NOW, () =>
    call(u, "POST", `/v1/mentor/conversations/${conversationId}/messages`, { text }),
  );
  expect(res.statusCode).toBe(200);
  const events = res.body
    .split("\n\n")
    .filter((e) => e.startsWith("data: "))
    .map((e) => JSON.parse(e.slice("data: ".length)) as MentorStreamEvent);
  const done = events.find((e): e is Extract<MentorStreamEvent, { type: "done" }> => e.type === "done");
  expect(done).toBeDefined();
  const streamed = events
    .filter((e): e is Extract<MentorStreamEvent, { type: "delta" }> => e.type === "delta")
    .map((e) => e.text)
    .join("");
  return { message: done!.message, streamed, sent: calls.at(-1)! };
}

describe("calculations in answers from the knowledge (ADR 0542)", () => {
  it("FACT-01: the model is told the date and zones; the server's result is streamed, shown, stored and replayed", async () => {
    const { person } = await organisation("Rückstellproben werden 21 Tage aufbewahrt.");
    const conversation = await start(person);
    const { message, streamed, sent } = await ask(
      person,
      conversation,
      "Bis wann wird meine Probe von heute aufbewahrt?",
      "Bis {{calc: today + 21 Tage}}.",
    );
    expect(sent.system).toContain(RULES.calculation);
    expect(JSON.stringify(sent.turn)).toContain("Now: Wednesday 2026-12-02");
    const shown = `Bis ${dayText("2026-12-23", "de")}.`;
    expect(message.text).toBe(shown);
    expect(streamed).toBe(shown);
    expect(message.calculations).toEqual([
      expect.objectContaining({ expression: "today + 21 Tage", gap: null, result: dayText("2026-12-23", "de") }),
    ]);
    expect(message.figuresChecked).toBeUndefined();

    const stored = (await call(person, "GET", `/v1/mentor/conversations/${conversation}`)).json();
    const answer = (stored.conversation.messages as (typeof message)[]).find((m) => m.role === "assistant")!;
    expect(answer.text).toBe(shown);
    expect(answer.calculations).toEqual(message.calculations);
    const later = await ask(person, conversation, "Danke.", "Gern.");
    expect(JSON.stringify(later.sent.history)).toContain(dayText("2026-12-23", "de"));
    expect(JSON.stringify(later.sent.history)).not.toContain("{{calc");
  });

  it("FACT-02: after the source changes, the old figure isn't calculated with any more, the new one is", async () => {
    const { person, write } = await organisation("Rückstellproben werden 21 Tage aufbewahrt.");
    await write("Rückstellproben werden 28 Tage aufbewahrt.");
    const conversation = await start(person);
    const stale = await ask(
      person,
      conversation,
      "Wie lange werden Rückstellproben aufbewahrt?",
      "Bis {{calc: today + 21 Tage}}.",
    );
    expect(stale.message.calculations).toEqual([
      expect.objectContaining({ gap: "value_not_in_source", gapValue: "21 Tage", result: null }),
    ]);
    expect(stale.message.text).not.toContain(dayText("2026-12-23", "de"));
    const fresh = await ask(
      person,
      conversation,
      "Wie lange werden Rückstellproben aufbewahrt?",
      "Bis {{calc: today + 28 Tage}}.",
    );
    expect(fresh.message.text).toBe(`Bis ${dayText("2026-12-30", "de")}.`);
  });

  it("FACT-03: a time without a zone counts in the organisation's, said with it and in the person's own time", async () => {
    const { person, tenantId } = await organisation("Proben werden werktags bis 17:00 angenommen.");
    await ctx.services.sql`update tenants set time_zone = 'Europe/Helsinki' where id = ${tenantId}`;
    await ctx.services.sql`
      update accounts set time_zone = 'Europe/Paris'
      where id = (select account_id from users where id = ${person.user.id})`;
    const { message } = await ask(
      person,
      await start(person),
      "Bis wann werden Proben angenommen?",
      "Heute bis {{calc: today 17:00}}.",
    );
    expect(message.calculations).toEqual([
      expect.objectContaining({
        gap: null,
        zone: "Europe/Helsinki",
        notes: expect.arrayContaining(["zone_of_organisation"]),
      }),
    ]);
    expect(message.text).toContain("Europe/Helsinki");
    expect(message.text).toContain("Europe/Paris");
  });

  it("FACT-03: a unit the source doesn't give is named as missing, in the answer itself", async () => {
    const { person } = await organisation("Rückgabe der Behälter innerhalb von 14 nach Erhalt.");
    const { message } = await ask(
      person,
      await start(person),
      "Wann ist die Rückgabe der Behälter fällig?",
      "Bis {{calc: today + 14 Tage}}.",
    );
    expect(message.calculations).toEqual([expect.objectContaining({ gap: "unit_not_in_source", result: null })]);
    expect(message.text).toMatch(/^Bis \[.*14 Tage.*\]\.$/);
  });

  it("names figures of a model that calculated itself, and the bot says so too; the answer stays", async () => {
    const { person } = await organisation("Rückstellproben werden 21 Tage aufbewahrt.");
    const { message } = await ask(
      person,
      await start(person),
      "Wie lange werden Rückstellproben aufbewahrt?",
      "Die Proben bleiben 30 Tage.",
    );
    expect(message.text).toBe("Die Proben bleiben 30 Tage.");
    expect(message.figuresChecked).toEqual([{ figure: "30 Tage", reason: "not_in_sources" }]);
    next = "Die Proben bleiben 30 Tage.";
    const got = await atInstant(NOW, () =>
      botAnswer(
        { app: ctx.app, sql: ctx.services.sql, cellId: loadConfig().cell.id },
        { tenantId: person.user.tenantId, userId: person.user.id, locale: "de" },
        "teams",
        "Wie lange werden Rückstellproben aufbewahrt?",
      ),
    );
    expect(got.text.startsWith("Die Proben bleiben 30 Tage.\n\n")).toBe(true);
    expect(got.text).toContain("30 Tage");
    expect(got.text.length).toBeGreaterThan("Die Proben bleiben 30 Tage.".length + 10);
  });

  it("does nothing outside the knowledge: the course mentor gets no block and calculates nothing", async () => {
    const owner = await signup(ctx.app);
    const pass = await calcFor(ctx.services.sql, {
      user: { sub: owner.user.id, tid: owner.user.tenantId } as never,
      tenantId: owner.user.tenantId,
      knowledge: false,
      sources: [{ text: "7 Tage" }],
      replay: { history: [] },
      history: [],
      body: { text: "x" },
      speaks: { language: "de" },
    });
    expect(pass.block).toBe("");
    expect(pass.push("{{calc: 7 Tage + 7 Tage}}")).toBe("{{calc: 7 Tage + 7 Tage}}");
    expect(pass.turn).toBeNull();
  });
});

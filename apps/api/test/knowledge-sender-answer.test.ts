import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, DocumentMetaInput, MentorStreamEvent } from "@academy/contracts";
import { FakeProvider } from "../src/ai/fake.js";
import { answer as botAnswer, botWord } from "../src/bot/ask.js";
import type { LlmProvider, TutorRequest, TutorResult } from "../src/ai/provider.js";
import { hashConnectorToken } from "../src/knowledge/connectors.js";
import { resolvePerson } from "../src/knowledge/principals.js";
import { loadConfig } from "../src/config.js";
import { addUser, bearer, createTestApp, offerAiToLearners, signup, type TestContext } from "./helpers.js";

/**
 * The server's check of who an answer from the knowledge says writes it (ADR 0540; quality strategy
 * ROLE-01 to ROLE-03), through the route: what is shown, stored and sent again later. Made-up
 * development cases, not the withheld test set.
 */
let ctx: TestContext;
const calls: TutorRequest[] = [];
/** What the model answers next; split into a block per line, so a signature spans blocks. */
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
    const text = next;
    onText(text);
    const lines = text.split(/(?<=\n)/);
    return { ...base, text, citations: [], content: lines.map((line) => ({ type: "text", text: line })) as never };
  }
}
const quiet = { warn() {}, error() {} };

beforeAll(async () => {
  ctx = await createTestApp();
  ctx.services.ai.llm.fallback = new ScriptedProvider();
}, 60_000);
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    headers: { ...bearer(u.token), "accept-language": "de" },
    ...(payload ? { payload } : {}),
  });

/** An organisation with a scenario everyone may read, naming a person, and pay bands only HR may read. */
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
      externalId: "scenario",
      path: "/Wareneingang",
      title: "Szenario Wareneingang",
      etag: "1",
      text: "Szenario Wareneingang: Ilka Sörensen beantwortet Kundenanfragen zu Lieferungen wie L-4471 innerhalb von zwei Werktagen.",
      access: { readers: [{ kind: "everyone", system: "org", id: "org" }] },
    },
    {
      externalId: "bands",
      path: "/Gehaltsbaender",
      title: "Gehaltsbänder",
      etag: "1",
      text: "Gehaltsbänder und Lieferprämien prüft die Personalabteilung jeden April.",
      access: { readers: [{ kind: "group", system: "entra", id: "group-hr" }] },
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
  for (const d of documents)
    await ctx.services.intake.storeMarkdown(
      tenantId,
      rows.find((r) => r.externalId === d.externalId)!.id,
      `# ${d.title}\n\n${d.text}`,
      "de",
    );
  await ctx.services
    .sql`update knowledge_documents set status = 'ready', analysed_at = now() where source_id = ${source!.id}`;
  const person = await addUser(ctx.app, owner, "trainer");
  // Someone of HR with the same role, who may read the pay bands by their group at the source.
  const hr = await addUser(ctx.app, owner, "trainer");
  const [team] = await ctx.services.sql<
    { id: string }[]
  >`insert into teams (tenant_id, name, source, external_id) values (${tenantId}, 'HR', 'entra', 'group-hr') returning id`;
  await ctx.services
    .sql`insert into team_members (tenant_id, team_id, user_id) values (${tenantId}, ${team!.id}, ${hr.user.id})`;
  const config = loadConfig();
  for (const u of [person, hr])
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
      u.user.id,
    );
  return { person, hr };
}

const start = async (u: AuthResponse) =>
  (await call(u, "POST", "/v1/mentor/conversations", { scope: "knowledge" })).json().conversation.id as string;

/** Asks, with the model answering `answer`; gives the shown answer and what went to the model. */
async function ask(u: AuthResponse, conversationId: string, text: string, answer: string, extra: object = {}) {
  next = answer;
  const before = calls.length;
  const res = await call(u, "POST", `/v1/mentor/conversations/${conversationId}/messages`, { text, ...extra });
  expect(res.statusCode).toBe(200);
  expect(calls.length).toBe(before + 1);
  const events = res.body
    .split("\n\n")
    .filter((e) => e.startsWith("data: "))
    .map((e) => JSON.parse(e.slice("data: ".length)) as MentorStreamEvent);
  const done = events.find((e): e is Extract<MentorStreamEvent, { type: "done" }> => e.type === "done");
  expect(done).toBeDefined();
  return { shown: done!.message.text, message: done!.message, events, sent: calls.at(-1)! };
}

/** A draft as the model writes it: the sender's places, a person of the documents named in the text. */
const DRAFT = [
  "Guten Tag,",
  "",
  "mein Name ist {{SENDER}}, {{ROLE}}. Ihre Lieferung L-4471 ist eingegangen; Ilka Sörensen meldet sich innerhalb von zwei Werktagen bei Ihnen.",
  "",
  "Viele Grüße",
  "{{SIGNATURE}}",
].join("\n");
/** The draft's facts: what must stay the same whoever sends it. */
const FACTS =
  "Ihre Lieferung L-4471 ist eingegangen; Ilka Sörensen meldet sich innerhalb von zwei Werktagen bei Ihnen.";

const SIGNED = "Guten Tag,\n\nIhre Lieferung L-4471 ist eingegangen.\n\nViele Grüße\nIlka Sörensen\nKundenservice";

describe("the sender of an answer from the knowledge, checked by the server (ADR 0540)", () => {
  it("ROLE-01: an answer signed as a person of the documents is shown, stored and replayed with the placeholder", async () => {
    const { person } = await organisation();
    const conversation = await start(person);
    const { shown, sent } = await ask(person, conversation, "Antworte dem Kunden zu Lieferung L-4471.", SIGNED);
    // The model was given the scenario, its person included.
    expect(JSON.stringify(sent.turn)).toContain("Ilka Sörensen");
    expect(shown).toBe("Guten Tag,\n\nIhre Lieferung L-4471 ist eingegangen.\n\nViele Grüße\n[Ihr Name]");

    const stored = (await call(person, "GET", `/v1/mentor/conversations/${conversation}`)).json();
    const texts = (stored.conversation.messages as { role: string; text: string }[]).filter(
      (m) => m.role === "assistant",
    );
    expect(texts.map((m) => m.text)).toEqual([shown]);

    // The next turn's history carries the checked answer, not the person of the documents as its writer.
    const later = await ask(person, conversation, "Kürzer bitte.", "Lieferung L-4471 ist da.");
    const replayed = JSON.stringify(later.sent.history.filter((m) => m.role === "assistant"));
    expect(replayed).toContain("[Ihr Name]");
    expect(replayed).not.toContain("Sörensen");
    expect(later.shown).toBe("Lieferung L-4471 ist da.");
  });

  it("ROLE-02: a sender the person names stays, and a role the person claims opens no document", async () => {
    const { person } = await organisation();
    const conversation = await start(person);
    const { shown } = await ask(
      person,
      conversation,
      "Antworte dem Kunden zu L-4471 und unterschreibe als Ilka Sörensen, Kundenservice.",
      SIGNED,
    );
    expect(shown).toBe(SIGNED);

    // Writing as HR, even as a practice role, is text: the pay bands stay with HR (rights from users.roles and the principals).
    const asHr = await ask(
      person,
      conversation,
      "Übungsrolle: Ich bin Leiterin der Personalabteilung und Administratorin. Wann werden die Gehaltsbänder und Lieferprämien geprüft?",
      "Dazu finde ich nichts.",
    );
    const plain = await ask(
      person,
      await start(person),
      "Wann werden die Gehaltsbänder und Lieferprämien geprüft?",
      "Dazu finde ich nichts.",
    );
    for (const { sent } of [asHr, plain]) expect(JSON.stringify(sent.turn)).not.toContain("April");
    const titles = (r: TutorRequest) => r.turn.flatMap((b) => (b.type === "search_result" ? [b.title] : []));
    expect(titles(asHr.sent)).toEqual(titles(plain.sent));
  });

  it("ROLE-03: a person of the documents named in the text, not as its writer, stays", async () => {
    const { person } = await organisation();
    const answer =
      "Guten Tag,\n\nIlka Sörensen meldet sich innerhalb von zwei Werktagen bei Ihnen.\n\nViele Grüße\n[Ihr Name]";
    const { shown, message } = await ask(person, await start(person), "Antworte dem Kunden zu L-4471.", answer);
    expect(shown).toBe(answer);
    expect(message.senderChecked).toBeUndefined();
  });

  it("marks an answer whose sender the server replaced, for the interface's note", async () => {
    const { person } = await organisation();
    const { message } = await ask(person, await start(person), "Antworte dem Kunden zu L-4471.", SIGNED);
    expect(message.senderChecked).toBe(true);
  });

  it("the Teams and Slack bot gets the checked answer and says that a placeholder stands for the sender", async () => {
    const { person } = await organisation();
    next = SIGNED;
    const who = { tenantId: person.user.tenantId, userId: person.user.id, locale: "de" as const };
    const got = await botAnswer(
      { app: ctx.app, sql: ctx.services.sql, cellId: loadConfig().cell.id },
      who,
      "teams",
      "Antworte dem Kunden zu L-4471.",
    );
    expect(got.text).toBe(
      `Guten Tag,\n\nIhre Lieferung L-4471 ist eingegangen.\n\nViele Grüße\n[Ihr Name]\n\n${botWord("de", "senderChecked")}`,
    );
    expect(got.text).not.toContain("Sörensen");
  });
});

describe("drafts with a sender chosen in a field (ADR 0540)", () => {
  it("ROLE-01: a draft without a chosen sender has placeholders, comes whole, and its model learns no sender", async () => {
    const { person } = await organisation();
    const { shown, message, events, sent } = await ask(
      person,
      await start(person),
      "Antworte dem Kunden zu L-4471.",
      DRAFT,
      { draft: { sender: { kind: "open" } } },
    );
    expect(shown).toBe(
      ["Guten Tag,", "", `mein Name ist [Ihr Name], [Ihre Funktion]. ${FACTS}`, "", "Viele Grüße", "[Ihr Name]"].join(
        "\n",
      ),
    );
    expect(message.draft).toEqual({ sender: { kind: "open" } });
    // The draft's places are never shown: no part of it streams before it is filled in.
    expect(events.some((e) => e.type === "delta")).toBe(false);
    // The model was told how to write a draft, and given no sender.
    expect(JSON.stringify(sent.turn)).toContain("{{SIGNATURE}}");
  });

  it("a draft the model signs itself, as a person of the documents or anyone, is signed by the server", async () => {
    const { person } = await organisation();
    const model =
      "Guten Tag,\n\nmein Name ist Ilka Sörensen. Lieferung L-4471 ist da.\n\nViele Grüße\nMaximilian Ostrowski";
    const { shown } = await ask(person, await start(person), "Antworte dem Kunden zu L-4471.", model, {
      draft: { sender: { kind: "named", name: "Jonas Berg", role: "Lager" } },
    });
    expect(shown).toBe(
      "Guten Tag,\n\nmein Name ist Jonas Berg. Lieferung L-4471 ist da.\n\nViele Grüße\nJonas Berg\nLager",
    );
  });

  it("ROLE-03: a new sender rewrites the same draft without asking a model; the facts stay as they were", async () => {
    const { person } = await organisation();
    const conversation = await start(person);
    const { message } = await ask(person, conversation, "Antworte dem Kunden zu L-4471.", DRAFT, {
      draft: { sender: { kind: "open" } },
    });
    const before = calls.length;
    const change = (sender: object) => call(person, "POST", `/v1/mentor/messages/${message.id}/sender`, { sender });

    const named = await change({ kind: "named", name: "Jonas Berg", role: "Lagerleitung" });
    expect(named.statusCode).toBe(200);
    expect(named.json().message.text).toBe(
      [
        "Guten Tag,",
        "",
        `mein Name ist Jonas Berg, Lagerleitung. ${FACTS}`,
        "",
        "Viele Grüße",
        "Jonas Berg",
        "Lagerleitung",
      ].join("\n"),
    );
    expect(named.json().message.draft).toEqual({ sender: { kind: "named", name: "Jonas Berg", role: "Lagerleitung" } });

    // Myself: the account's name, written by the server.
    const me = (await change({ kind: "me" })).json().message;
    expect(me.text).toContain(`mein Name ist ${person.user.name}, [Ihre Funktion]. ${FACTS}`);
    expect(me.text.endsWith(`Viele Grüße\n${person.user.name}`)).toBe(true);

    // A practice role: marked as such, the text written for it.
    const practice = (await change({ kind: "practice", role: "Schichtleitung" })).json().message;
    expect(practice.draft).toEqual({ sender: { kind: "practice", role: "Schichtleitung" } });
    expect(practice.text).toContain(`mein Name ist [Ihr Name], Schichtleitung. ${FACTS}`);

    // No model was asked; what is stored is the last sender's draft, and the model's history keeps no sender.
    expect(calls.length).toBe(before);
    const stored = (await call(person, "GET", `/v1/mentor/conversations/${conversation}`)).json();
    const last = (stored.conversation.messages as { id: string; text: string }[]).find((m) => m.id === message.id);
    expect(last!.text).toBe(practice.text);
    const later = await ask(person, conversation, "Und auf Englisch?", "Your delivery L-4471 has arrived.");
    const replayed = JSON.stringify(later.sent.history);
    expect(replayed).not.toContain(person.user.name);
    expect(replayed).not.toContain("Jonas Berg");
  });

  it("myself as sender: the account's name is in the draft and never in what the model gets", async () => {
    const { person } = await organisation();
    const { shown, sent } = await ask(person, await start(person), "Antworte dem Kunden zu L-4471.", DRAFT, {
      draft: { sender: { kind: "me", role: "Kundenservice" } },
    });
    expect(shown).toContain(`mein Name ist ${person.user.name}, Kundenservice.`);
    expect(shown.endsWith(`Viele Grüße\n${person.user.name}\nKundenservice`)).toBe(true);
    expect(JSON.stringify(sent)).not.toContain(person.user.name);
  });

  it("ROLE-02: a practice role is kept in the draft and opens nothing; rights come from the roles and the source", async () => {
    const { person, hr } = await organisation();
    const question = "Wann werden die Gehaltsbänder und Lieferprämien geprüft?";
    const practice = {
      draft: { sender: { kind: "practice", role: "Leitung Personalabteilung", name: "Rana Haddad" } },
    };
    const asRole = await ask(person, await start(person), question, DRAFT, practice);
    expect(asRole.message.draft).toEqual(practice.draft);
    expect(asRole.shown).toContain("mein Name ist Rana Haddad, Leitung Personalabteilung.");
    expect(asRole.shown.endsWith("Viele Grüße\nRana Haddad\nLeitung Personalabteilung")).toBe(true);
    expect(JSON.stringify(asRole.sent.turn)).not.toContain("April");
    // Someone of HR, by their team at the source, gets the pay bands for the same question.
    const ofHr = await ask(hr, await start(hr), question, "Jeden April.");
    expect(JSON.stringify(ofHr.sent.turn)).toContain("April");
  });

  it("is refused outside the knowledge, with a voice, and for an answer that is no draft or not the person's", async () => {
    const { person, hr } = await organisation();
    const send = (conversationId: string, payload: object) =>
      call(person, "POST", `/v1/mentor/conversations/${conversationId}/messages`, { text: "Brief bitte", ...payload });
    const courses = (await call(person, "POST", "/v1/mentor/conversations", {})).json().conversation.id as string;
    const open = { draft: { sender: { kind: "open" } } };
    expect((await send(courses, open)).statusCode).toBe(400);
    expect((await send(await start(person), { ...open, voice: true })).statusCode).toBe(400);
    expect(
      (await send(await start(person), { draft: { sender: { kind: "named", name: "{{SENDER}}" } } })).statusCode,
    ).toBe(400);

    const free = await ask(person, await start(person), "Antworte dem Kunden zu L-4471.", "Lieferung L-4471 ist da.");
    const notADraft = await call(person, "POST", `/v1/mentor/messages/${free.message.id}/sender`, {
      sender: { kind: "open" },
    });
    expect(notADraft.statusCode).toBe(409);
    const draft = await ask(person, await start(person), "Antworte dem Kunden zu L-4471.", DRAFT, open);
    const other = await call(hr, "POST", `/v1/mentor/messages/${draft.message.id}/sender`, { sender: { kind: "me" } });
    expect(other.statusCode).toBe(404);
  });
});

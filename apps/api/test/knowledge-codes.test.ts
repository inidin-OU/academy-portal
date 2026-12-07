import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { FakeProvider } from "../src/ai/fake.js";
import { redact } from "../src/ai/gateway.js";
import { KNOWLEDGE_MENTOR_SYSTEM } from "../src/ai/prompts.js";
import type { LlmProvider, TutorRequest } from "../src/ai/provider.js";
import { withTenant } from "../src/db/client.js";
import { dropDuplicates, queryCodes, titleNames, withKept } from "../src/knowledge/codes.js";
import { searchKnowledge } from "../src/knowledge/search.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { seedKnowledge } from "./knowledge-helpers.js";

// The owner's report of 28.11.2026 on the company-knowledge mode (ADR 0496), with made-up data only.
let ctx: TestContext;
const calls: TutorRequest[] = [];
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

beforeAll(async () => {
  ctx = await createTestApp();
  ctx.services.ai.llm.fallback = new SpyProvider();
}, 60_000);
afterAll(() => ctx.close());

const profile = `# Unternehmensprofil Nordwerk Haustechnik

Nordwerk betreut Lüftung, Heizung und Klima für Gewerbekunden. Die Servicekoordination nimmt Störungsmeldungen auf, prüft Vertrag und Priorität und sorgt für eine qualifizierte persönliche Rückmeldung.

## Ein erster Fall in der Einarbeitung

In der Einarbeitung begleitet die neue Kollegin den Fall T2026-0201: eine Lüftungsstörung bei einem Kunden. Sie lernt, eine Störungsmeldung aufzunehmen, Rückfragen zu stellen und keine voreiligen Zusagen zu machen. Eine automatische Eingangsbestätigung ist keine Rückmeldung. Quellen und offene Punkte werden getrennt.`;

const CASE = "20_Kundenanfrage_T2026_0201.pdf";
const CONTRACT = "11_Servicevertrag_K1001.pdf";
const corpus = [
  { title: "01_Unternehmensprofil.txt", markdown: profile, language: "de" },
  // The same document again, as an older upload of another format.
  {
    title: "01_Unternehmensprofil.pdf",
    markdown: profile.replace("Gewerbekunden.", "Gewerbekunden.\n"),
    language: "de",
  },
  {
    title: CONTRACT,
    language: "de",
    markdown: `# Servicevertrag K1001 – Komfort

## Reaktionszeiten

Priorität P2: qualifizierte persönliche Reaktion innerhalb von 1 Servicestunde. Servicezeit Mo–Fr 08:00–17:00. Eine automatische Eingangsbestätigung ersetzt die persönliche Reaktion nicht; sie sagt weder Ankunft noch Reparatur zu.

## Beispiel

Meldung Mo 16.11.2026 08:20, P2, Komfort: persönliche Rückmeldung bis 09:20.`,
  },
  {
    title: "18_FAQ_Servicekoordination.txt",
    language: "de",
    markdown: `# FAQ Servicekoordination

Wie nehme ich eine Störungsmeldung auf, ohne voreilige Zusagen? Neue Mitarbeitende in der Servicekoordination fragen nach Beobachtung, Ort und Erreichbarkeit. Keine Zusagen zu Termin, Kosten oder Reparatur. Belegte Fakten und offene Punkte trennen, Quellen nennen.

Was ist eine Lernübung? Eine Übungsaufgabe mit Lernziel, kurzer Erklärung und Kontrollfragen mit Musterantworten für neue Mitarbeitende.`,
  },
  {
    title: "24_Ticketanlage_Trainingsablauf.pdf",
    language: "de",
    markdown: `# Ticketanlage im Trainingsablauf

Für neue Mitarbeitende in der Servicekoordination: ein kurzer Lernbaustein zur Ticketanlage mit beobachtbarem Lernziel, Erklärung, Übungsaufgabe und Kontrollfragen mit Musterantworten. Die Trainingsleitung gibt die Meldung zum Übungsfall vor. Keine Zusagen, keine erfundenen Gerätedetails, konkrete Quellen nennen, belegte Fakten von offenen Punkten trennen. Nur Entwurf, keine Freigabe.`,
  },
  {
    title: "04_Rollenprofil_Servicekoordination.txt",
    language: "de",
    markdown: `# Rollenprofil Servicekoordination

Die Servicekoordination nimmt Störungsmeldungen auf, trennt Kundenbeobachtung und technischen Befund und gibt keine voreiligen Zusagen. Beurteilungsraster für eine Lernübung: Lernziel, Übungsaufgabe, Kontrollfragen, Quellen, offene Punkte.`,
  },
  {
    title: CASE,
    language: "de",
    markdown: `# Kundenanfrage T2026-0201

Eingang Montag 16.11.2026 08:20. Die Kundin meldet für das Kontorhaus am Park: der Empfang bemerkte gegen 07:50 keinen Luftstrom bei den Besprechungsräumen im 1. OG; die vom Flur sichtbare Anzeige ist dunkel, kein Fehlercode. Anlagenkennung fehlt. Niemand hat Abdeckungen geöffnet. Wunsch: möglichst heute Besuch, kein Termin bestätigt.`,
  },
];

const RUN = "TV-GP-20261128-01";
const P04 = `Interne Generalprobe ${RUN} – Lernübung. Erstelle aus dem Nordwerk-Firmenwissen einen kurzen Lernbaustein „Eine Störungsmeldung aufnehmen, ohne voreilige Zusagen“ für neue Mitarbeitende in der Servicekoordination. Etwa 300 Wörter mit einem beobachtbaren Lernziel, kurzer Erklärung, Übungsaufgabe zum Fall T2026-0201 und drei Kontrollfragen mit Musterantworten. Nenne konkrete Quellen und trenne belegte Fakten von offenen Punkten. Vollständig fiktive Demo. Nur Entwurf einer geplanten Übung: Niemand hat sie absolviert, keine betriebliche Freigabe, keine erfundenen Gerätedetails oder persönlichen Einsatztermine.`;
const P01 = `Interne Generalprobe ${RUN}. Wir spielen mit vollständig fiktiven Nordwerk-Daten den Servicefall T2026-0201 durch. Szenariozeit: Montag, 16.11.2026, Eingang 08:20 Uhr. Wenn P2 und der Komfort-Vertrag bestätigt sind: Bis wann muss die qualifizierte persönliche Rückmeldung erfolgen? Was muss sie enthalten, reicht eine automatische Eingangsbestätigung, und ist damit Ankunft oder Reparatur zugesagt? Antworte knapp aus dem Firmenwissen und nenne konkrete Quellen. Sage offen, wenn die abgerufenen Belege nicht ausreichen.`;

const call = (u: AuthResponse, method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

async function organisation() {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId;
  const seeded = await seedKnowledge(ctx, tenantId, corpus);
  return { owner, tenantId, ...seeded };
}

async function ask(u: AuthResponse, text: string) {
  const id = (await call(u, "POST", "/v1/mentor/conversations", { scope: "knowledge" })).json().conversation.id;
  const res = await call(u, "POST", `/v1/mentor/conversations/${id}/messages`, { text });
  expect(res.statusCode).toBe(200);
  const req = calls.at(-1)!;
  // The search results of the turn, by their documents' titles.
  const titles = req.turn.flatMap((b) => (b.type === "search_result" ? [b.title.split(" — ")[0]!] : []));
  return { id, req, titles, turn: JSON.stringify(req.turn) };
}

const search = (tenantId: string, query: string, viewer?: { userId: string; mode: "person" }) =>
  withTenant(ctx.services.sql, { tenantId }, (tx) =>
    searchKnowledge(tx, ctx.services.keyring, tenantId, { query: redact(query), limit: 6, viewer }),
  );

describe("phone numbers and codes in a question (TV-BUG-03)", () => {
  it("keeps codes and dates as they are, and still masks phone numbers", () => {
    for (const kept of [
      `Generalprobe ${RUN} – Lernübung`,
      "Fälle T2026-0201 und T2026-0160-E04",
      "Montag, 16.11.2026, Eingang 08:20 Uhr",
      "Fr 20.11.2026 16:30",
      "2026-11-16 08:20 und 11/20/2026",
    ])
      expect(redact(kept)).toBe(kept);
    expect(redact("Ruf an: 030 1234 5678 oder +49 151 2345 6789")).toBe("Ruf an: [phone] oder [phone]");
    // A hyphen after a word in lower case, or a slash, glues no code: these are phone numbers, whole (ADR 0506).
    expect(redact("Tel-0301234567, Fax 0171/123456789, (030) 1234567")).toBe("Tel-[phone], Fax [phone], [phone]");
    // TV-BUG-03-R1: a label in capitals is no code, and a number right after a code is still masked.
    expect(redact("TEL-0301234567, FAX-0301234567")).toBe("TEL-[phone], FAX-[phone]");
    expect(redact(`${RUN} 0151 2345 6789`)).toBe(`${RUN} [phone]`);
    // No date, but no phone shape either: dotted groups without a leading 0 or "+" stay (ADR 0507).
    expect(redact("13.31.2026")).toBe("13.31.2026");
    expect(redact("a@b.co 0151-234 5678")).toBe("[email] [phone]");
  });

  it("reaches the model unchanged, and is stored as written", async () => {
    const { owner } = await organisation();
    const { id, turn } = await ask(owner, `${P04} Vergleiche mit T2026-0160-E04. Rückruf unter 0151 2345 6789.`);
    expect(turn).toContain(`Interne Generalprobe ${RUN} – Lernübung`);
    expect(turn).toContain("T2026-0160-E04");
    expect(turn).toContain("Rückruf unter [phone].");
    expect(turn).not.toContain("TV-GP-[phone]");
    const shown = (await call(owner, "GET", `/v1/mentor/conversations/${id}`)).json().conversation;
    expect(shown.messages[0].text).toContain(RUN);
  });

  it("sends a code to the model, but not the phone number right after it or behind a label (TV-BUG-03-R1)", async () => {
    const { owner } = await organisation();
    const { turn } = await ask(owner, `Lauf ${RUN} 0151 2345 6789, Rückruf TEL-0301234567 oder FAX-0307654321.`);
    expect(turn).toContain(`Lauf ${RUN} [phone], Rückruf TEL-[phone] oder FAX-[phone].`);
    for (const number of ["0151 2345 6789", "0301234567", "0307654321"]) expect(turn).not.toContain(number);
  });
});

describe("codes and duplicates in the knowledge search (TV-BUG-01, TV-BUG-02)", () => {
  it("finds the codes of a question, and titles that name them", () => {
    expect(queryCodes(P01)).toEqual(["tv-gp-20261128-01", "t2026-0201", "p2"]);
    expect(queryCodes("Störungsmeldung um 08:20 im 1. OG, 300 Wörter, [phone], [Person 1]")).toEqual([]);
    expect(titleNames(CASE, "t2026-0201")).toBe(true);
    expect(titleNames(CONTRACT, "k1001")).toBe(true);
    expect(titleNames("11_Servicevertrag_K10011.pdf", "k1001")).toBe(false);
    expect(titleNames(CASE, "p2")).toBe(false);
  });

  it("keeps one of two passages with the same text, and every kept passage among the results", () => {
    const hits = [
      { chunkId: "1", text: "Die Rückmeldung kommt innerhalb einer Servicestunde." },
      { chunkId: "2", text: "Die Rückmeldung kommt innerhalb einer Servicestunde" },
      { chunkId: "3", text: "Ganz etwas anderes steht hier." },
    ];
    expect(dropDuplicates(hits).map((h) => h.chunkId)).toEqual(["1", "3"]);
    expect(dropDuplicates(hits, ["2"]).map((h) => h.chunkId)).toEqual(["2", "3"]);
    expect(withKept(hits, ["3"], 1).map((h) => h.chunkId)).toEqual(["3"]);
    expect(withKept(hits, ["1"], 2).map((h) => h.chunkId)).toEqual(["1", "2"]);
  });

  // Near copies that say something else stay (ADR 0508, test matrix RET-04).
  const rule =
    "Reklamationen werden innerhalb von 30 Tagen nach Lieferung schriftlich beim Kundendienst eingereicht, " +
    "zusammen mit der Rechnung, der Seriennummer des Geräts und einer kurzen Beschreibung des Fehlers.";
  const ids = (texts: string[]) =>
    dropDuplicates(texts.map((text, i) => ({ chunkId: String(i + 1), text }))).map((h) => h.chunkId);

  it("keeps a passage that differs in a number, a unit or a version", () => {
    expect(ids([rule, rule.replace("30 Tagen", "60 Tagen")])).toEqual(["1", "2"]);
    expect(ids([rule, rule.replace("30 Tagen", "30 Stunden")])).toEqual(["1", "2"]);
    const v = "Installation guide for the gateway, release 2.3: connect the power supply, then the network cable.";
    expect(ids([v, v.replace("2.3", "2.4")])).toEqual(["1", "2"]);
  });

  it("keeps a passage that differs in a negation, a modal, a condition or a bound", () => {
    const must = rule.replace("werden innerhalb", "müssen innerhalb");
    expect(ids([must, must.replace("müssen innerhalb", "müssen nicht innerhalb")])).toEqual(["1", "2"]);
    expect(ids([must, rule.replace("werden innerhalb", "können innerhalb")])).toEqual(["1", "2"]);
    const en =
      "Orders are shipped the next working day when they arrive before noon, by parcel service, with tracking " +
      "and insurance, to every address in the country.";
    expect(ids([en, en.replace("when they arrive", "unless they arrive")])).toEqual(["1", "2"]);
    expect(ids([en, en.replace("before noon", "after noon")])).toEqual(["1", "2"]);
    expect(ids([en, en.replace("are shipped", "are not shipped")])).toEqual(["1", "2"]);
    const fr =
      "Le remboursement est accordé sans justificatif jusqu'à 50 euros, par virement, dans un délai de dix jours.";
    expect(ids([fr, fr.replace("sans justificatif", "avec justificatif")])).toEqual(["1", "2"]);
  });

  it("keeps the same anchors in another order apart", () => {
    const a =
      "Der Zugang muss nicht beantragt werden, die Schulung muss vor dem Start besucht werden, beides einmalig.";
    const b =
      "Der Zugang muss beantragt werden, die Schulung muss nicht vor dem Start besucht werden, beides einmalig.";
    expect(ids([a, b])).toEqual(["1", "2"]);
  });

  it("still drops a copy that differs only in layout, case or a filler word", () => {
    expect(ids([rule, rule.replace(", zusammen", ",\nzusammen").toUpperCase()])).toEqual(["1"]);
    expect(ids([rule, rule.replace("kurzen Beschreibung", "knappen Beschreibung")])).toEqual(["1"]);
  });

  it("gives the training exercise the customer's report of its case", async () => {
    const { owner } = await organisation();
    const { titles } = await ask(owner, P04);
    expect(titles).toContain(CASE);
    expect(titles.length).toBeLessThanOrEqual(6);
  });

  it("gives the deadline question the contract's rule and example, and each text once", async () => {
    const { owner, tenantId } = await organisation();
    const { titles, turn } = await ask(owner, P01);
    expect(titles).toContain(CONTRACT);
    expect(turn).toContain("Montag, 16.11.2026, Eingang 08:20 Uhr");
    const hits = await search(tenantId, P01);
    expect(hits.some((h) => h.text.includes("1 Servicestunde"))).toBe(true);
    // The profile is there twice (TXT and PDF): each of its passages once is enough.
    const profiles = hits.filter((h) => h.title.startsWith("01_Unternehmensprofil"));
    expect(profiles.length).toBeGreaterThan(0);
    expect(new Set(profiles.map((h) => h.heading)).size).toBe(profiles.length);
    expect(titles.length).toBe(hits.length);
    // Another deadline, on a Friday afternoon: the rule is found by the same words.
    const friday = await search(
      tenantId,
      "P2 und Komfort-Vertrag, Eingang Fr 20.11.2026 16:30: bis wann die Rückmeldung?",
    );
    expect(friday.map((h) => h.title)).toContain(CONTRACT);
  });

  it("finds a document named after the code, also where its text writes it another way", async () => {
    const { tenantId } = await organisation();
    await seedKnowledge(ctx, tenantId, [
      {
        title: "21_Kundenanfrage_T2026_0333.pdf",
        language: "de",
        markdown: "# Kundenanfrage\n\nTicket 0333: im Lager tropft Wasser aus der Decke.",
      },
    ]);
    const hits = await search(tenantId, `${P04.replace("T2026-0201", "T2026-0333")}`);
    expect(hits.map((h) => h.title)).toContain("21_Kundenanfrage_T2026_0333.pdf");
  });

  it("never reaches a document the person may not read, also by its code", async () => {
    const { owner, tenantId, sourceId, documentIds } = await organisation();
    const person = await addUser(ctx.app, owner, "student");
    await ctx.services.sql`update knowledge_sources set audience_all = true where id = ${sourceId}`;
    // The report is known to be readable by nobody here.
    await ctx.services.sql`update knowledge_documents set access_known = true where id = ${documentIds.at(-1)!}`;
    const viewer = { userId: person.user.id, mode: "person" as const };
    const hits = await search(tenantId, P04, viewer);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.map((h) => h.title)).not.toContain(CASE);
    expect((await search(tenantId, "T2026-0201", viewer)).map((h) => h.title)).not.toContain(CASE);
    expect((await search(tenantId, "T2026-0201")).map((h) => h.title)).toContain(CASE);
  });
});

describe("the sender of a draft (TV-BUG-04)", () => {
  it("is the one the person names, else a marked placeholder, never someone from the documents", () => {
    expect(KNOWLEDGE_MENTOR_SYSTEM).toContain(
      "People in the documents (in an example, a training case, a scenario or a role profile) are not the person you are talking to.",
    );
    expect(KNOWLEDGE_MENTOR_SYSTEM).toContain("its sender is the one the person names in this conversation");
    expect(KNOWLEDGE_MENTOR_SYSTEM).toContain("such as [Your name] or [Ihr Name]");
    expect(KNOWLEDGE_MENTOR_SYSTEM).toContain("never put in someone from the documents, and don't guess");
    expect(KNOWLEDGE_MENTOR_SYSTEM).toContain("Changing the sender changes nothing else in the text.");
  });
});

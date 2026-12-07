// The analysis agent keeping the structure of documents about people and removing the people of the others,
// and a document skipped, forced or read again; one part of the knowledge connector tests (knowledge.test.ts).
import sharp from "sharp";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { connectorPaths, type PortalMessage } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { KnowledgeAnalyser } from "../src/knowledge/analyse.js";
import type { NameFinder } from "../src/knowledge/names.js";
import type { ReviewUse } from "../src/knowledge/review-connection.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { fakeClamd } from "./file-fixtures.js";
import { manifest } from "./knowledge-fixtures.js";

let ctx: TestContext;
const HOST_SECRET = "host-secret-0123456789-0123456789-0123456789";
let wsBase: string;
const clamd = fakeClamd();
let docling: Server;
const doclingSeen: { key: string | undefined; bytes: number; pictures: boolean }[] = [];
/** Pictures the stand-in embeds when asked for them (ADR 0398): a diagram twice and an icon. */
let embedded = "";

/** docling-serve stand-in: every file reads as the same short policy. */
function fakeDocling(): Promise<string> {
  docling = createServer((req, res) => {
    const json = (body: unknown) =>
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.method === "POST" && req.url === "/v1/convert/file/async") {
      let bytes = 0;
      let body = "";
      req.on("data", (c: Buffer) => {
        bytes += c.length;
        body += c.toString("latin1");
      });
      req.on("end", () => {
        doclingSeen.push({
          key: req.headers["x-api-key"] as string | undefined,
          bytes,
          pictures: body.includes("embedded"),
        });
        json({ task_id: "t1", task_status: "pending" });
      });
      return;
    }
    if (req.url === "/v1/status/poll/t1") return json({ task_id: "t1", task_status: "success" });
    if (req.url === "/v1/result/t1") {
      const md = "# Travel policy\n\nTravel by train where you can.";
      return json({
        status: "success",
        document: { md_content: doclingSeen.at(-1)?.pictures ? `${md}\n\n${embedded}\n\nKeep receipts.` : md },
      });
    }
    res.writeHead(404).end();
  });
  return new Promise((resolve) =>
    docling.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(docling.address() as AddressInfo).port}`)),
  );
}

beforeAll(async () => {
  const doclingUrl = await fakeDocling();
  const picture = (w: number, h: number) =>
    sharp({ create: { width: w, height: h, channels: 3, background: "#3366cc" } })
      .png()
      .toBuffer();
  const diagram = `![Image](data:image/png;base64,${(await picture(240, 160)).toString("base64")})`;
  embedded = `${diagram}\n\n![Image](data:image/png;base64,${(await picture(24, 24)).toString("base64")})\n\n${diagram}`;
  const base = loadConfig();
  const clamdSocket = await clamd.start();
  ctx = await createTestApp({
    knowledge: { ...base.knowledge, doclingUrl, doclingApiKey: "docling-key", hostSecret: HOST_SECRET, clamdSocket },
  });
  const address = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  wsBase = address.replace("http", "ws");
});
afterAll(async () => {
  await ctx.close();
  docling.close();
  clamd.stop();
});

const call = (token: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(token),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });

/** A connector as seen from the portal: answers requests with the handler it is given. */
class FakeConnector {
  readonly messages: PortalMessage[] = [];
  closed: { code: number; reason: string } | null = null;
  handler: (method: string, params: Record<string, unknown>) => Promise<unknown> = async () => ({});

  private constructor(readonly ws: WebSocket) {
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString()) as PortalMessage;
      this.messages.push(msg);
      if (msg.op === "request") {
        this.handler(msg.method, msg.params as Record<string, unknown>).then(
          (result) => this.send({ op: "result", id: msg.id, ok: true, result }),
          (err: { code?: string; message: string }) =>
            this.send({
              op: "result",
              id: msg.id,
              ok: false,
              error: { code: err.code ?? "internal", message: err.message },
            }),
        );
      }
    });
    ws.on("close", (code, reason) => (this.closed = { code, reason: reason.toString() }));
  }

  static async connect(
    token: string,
    hello: Record<string, unknown> = { manifest, local: { root: true } },
  ): Promise<FakeConnector> {
    const ws = new WebSocket(`${wsBase}${connectorPaths.channel}`, { headers: { authorization: `Bearer ${token}` } });
    await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
    const c = new FakeConnector(ws);
    c.send({ op: "hello", protocol: 1, host: "files01", ...hello });
    return c;
  }

  send(msg: unknown) {
    this.ws.send(JSON.stringify(msg));
  }

  async until(pred: () => boolean, timeout = 3000) {
    const start = Date.now();
    while (!pred()) {
      if (Date.now() - start > timeout) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 20));
    }
  }
}

async function organisation() {
  const owner = await signup(ctx.app);
  await ctx.services.sql`update tenants set knowledge_sources = true where id = ${owner.user.tenantId}`;
  return owner;
}

async function connector(token: string, name = "Files") {
  const res = await call(token, "POST", "/v1/admin/knowledge/connectors", {
    name,
    mode: "customer",
    type: "test.files",
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { connector: { id: string }; token: string };
}

describe("the analysis agent", () => {
  const quiet = { error() {}, warn() {} };
  const analyser = (names?: NameFinder | null, review?: () => Promise<ReviewUse>) =>
    new KnowledgeAnalyser({
      sql: ctx.services.sql,
      keyring: ctx.services.keyring,
      gateway: ctx.services.ai,
      log: quiet,
      names,
      review: review ?? (async () => ({ kind: "none" })),
    });
  const drain = async (names?: NameFinder | null, review?: () => Promise<ReviewUse>) => {
    const a = analyser(names, review);
    for (let i = 0; i < 50 && (await a.processNext()); i++);
  };

  async function withDocuments(docs: { id: string; markdown: string; restricted?: boolean }[]) {
    const owner = await organisation();
    const { connector: created, token } = await connector(owner.token);
    const c = await FakeConnector.connect(token);
    await c.until(() => c.messages.some((m) => m.op === "welcome"));
    c.ws.close();
    const source = (
      await call(owner.token, "POST", "/v1/admin/knowledge/sources", {
        connectorId: created.id,
        name: "Docs",
        settings: { folder: "/docs" },
      })
    ).json().source;
    await call(token, "POST", connectorPaths.documents(source.id), {
      documents: docs.map((d) => ({
        externalId: d.id,
        path: `/docs/${d.id}`,
        title: d.id,
        etag: "1",
        restricted: d.restricted ?? null,
      })),
    });
    for (const d of docs)
      await call(token, "PUT", connectorPaths.content(source.id, d.id), {
        type: "document",
        version: 1,
        markdown: d.markdown,
      });
    return { owner, token, source };
  }

  const list = async (token: string, query = "") =>
    (await call(token, "GET", `/v1/admin/knowledge/documents${query}`)).json() as {
      documents: {
        id: string;
        title: string;
        status: string;
        statusReason: string | null;
        topics: { id: string; name: string }[];
      }[];
      total: number;
    };

  it("keeps only the structure of a payslip and a shift plan, nothing of the people in them (ADR 0479)", async () => {
    const payslip = [
      "# Entgeltabrechnung November 2026",
      "",
      "Herrn",
      "Max Müller",
      "Lindenweg 7",
      "",
      "| Feld | Wert |",
      "|---|---|",
      "| Personalnummer | 004711 |",
      "| Geburtsdatum | 14.03.1981 |",
      "| Konfession | rk |",
      "",
      "| Lohnart | Bezeichnung | Betrag |",
      "|---|---|---|",
      "| 1000 | Grundgehalt | 4.312,50 |",
      "| | Netto | 3.155,07 |",
    ].join("\n");
    const shifts = [
      "# Einsatzplanung KW 47 – Halle 1",
      "",
      "| Schicht | Mo | Di |",
      "|---|---|---|",
      "| Früh 06–14 | Max Müller (V), Jana Roth, MM | Erika Weber (V), Ole Kim, JR |",
      "",
      "Mindestbesetzung je Schicht: 1 Schichtverantwortliche/r + 2 Mitarbeitende. Krank: Ole Kim ab 21.11.",
    ].join("\n");
    const { owner } = await withDocuments([
      { id: "abrechnung.md", markdown: payslip },
      { id: "schichten.md", markdown: shifts },
      { id: "notiz.md", markdown: "# Entgeltabrechnung\n\nDas Gehalt von Max Müller beträgt viel." },
    ]);
    await drain();
    const docs = await list(owner.token);
    const status = Object.fromEntries(docs.documents.map((d) => [d.title, [d.status, d.statusReason]]));
    expect(status).toEqual({
      "abrechnung.md": ["ready", null],
      "schichten.md": ["ready", null],
      // Only plain sentences about a person: no layout to keep, so nothing is kept.
      "notiz.md": ["excluded", "structure_unrecognised"],
    });
    const passagesOf = async (title: string) => {
      const id = docs.documents.find((d) => d.title === title)!.id;
      const rows = await ctx.services.sql<{ heading: string; text: string }[]>`
        select heading, text from knowledge_document_chunks where document_id = ${id} order by seq
      `;
      const texts = await Promise.all(
        rows.map((r) =>
          ctx.services.keyring.decrypt(
            ctx.services.sql as never,
            owner.user.tenantId,
            "knowledge_document_chunks.text",
            r.text,
          ),
        ),
      );
      return { id, all: `${rows.map((r) => r.heading).join("\n")}\n${texts.join("\n")}` };
    };
    const slip = await passagesOf("abrechnung.md");
    expect(slip.all).toContain("Entgeltabrechnung November – Aufbau");
    expect(slip.all).toContain("Lohnart, Bezeichnung, Betrag");
    expect(slip.all).not.toMatch(/Müller|Lindenweg|004711|14\.03\.1981|4\.312|3\.155|\brk\b/);
    const plan = await passagesOf("schichten.md");
    expect(plan.all).toContain("Mindestbesetzung je Schicht: 1 Schichtverantwortliche/r + 2 Mitarbeitende.");
    expect(plan.all).toContain("eine Person mit Verantwortung (V)");
    expect(plan.all).not.toMatch(/Müller|Weber|Roth|Ole|Kim|\bMM\b|\bJR\b|Krank/);
    const detail = (await call(owner.token, "GET", `/v1/admin/knowledge/documents/${slip.id}`)).json().document;
    expect(detail).toMatchObject({ peopleUse: "structure", personalData: false, sensitivity: "internal" });
    expect(detail.summary).not.toMatch(/Müller|004711/);
    // Learners, search and courses see the description's title, administrators the source's.
    const [clean] = await ctx.services.sql<{ cleanTitle: string | null }[]>`
      select clean_title from knowledge_documents where id = ${slip.id}
    `;
    expect(clean!.cleanTitle).toBe("Entgeltabrechnung November – Aufbau");
    // Analysed again means read again from the source: the passages are its description now.
    const again = await call(owner.token, "POST", `/v1/admin/knowledge/documents/${slip.id}/decision`, {
      decision: "reanalyse",
    });
    expect(again.json()).toEqual({ status: "awaiting_content" });
  });

  it("leaves out documents about people, removes the people of the others, keeps the subject matter (ADR 0466, 0491)", async () => {
    const { owner } = await withDocuments([
      {
        id: "anlagen.md",
        markdown: [
          "# Anlagen und Kunden",
          "",
          "| Anlage | Kunde | Ansprechpartner | Leistung |",
          "|---|---|---|---|",
          "| A-100 | Müller GmbH | Max Müller | 400 V |",
          "| A-200 | Beispiel AG | Erika Weber | 230 V |",
          "",
          "## Wartung",
          "",
          "Bei Störungen ruft Herr Max Müller an: max.mueller@example.com, +49 170 1234567. Erika Weber prüft monatlich.",
        ].join("\n"),
      },
      {
        id: "schichten.md",
        markdown:
          "# Schichtplan Halle 1\n\nHerr Tom Berg übernimmt die Frühschicht.\n\n## Abwesenheit\n\nTom Berg ist krank gemeldet bis Freitag.",
      },
      { id: "anleitung.md", markdown: "# Ölwechsel\n\nFragen an Herr Paul Klein. Öl alle 500 Stunden wechseln." },
      { id: "bewerbung.md", markdown: "# Bewerbung\n\nBewerbung als Technikerin bei der Firma, Lebenslauf anbei." },
    ]);
    await drain();
    const docs = await list(owner.token);
    const status = Object.fromEntries(docs.documents.map((d) => [d.title, [d.status, d.statusReason]]));
    expect(status).toEqual({
      "anlagen.md": ["ready", null],
      "schichten.md": ["ready", null],
      "anleitung.md": ["ready", null],
      "bewerbung.md": ["excluded", "personal_data"],
    });
    const texts = async (title: string) => {
      const id = docs.documents.find((d) => d.title === title)!.id;
      const chunks = await ctx.services.sql<
        { heading: string; text: string; tsv: string }[]
      >`select heading, text, tsv::text from knowledge_document_chunks where document_id = ${id} order by seq`;
      const plain = await Promise.all(
        chunks.map((c) =>
          ctx.services.keyring.decrypt(
            ctx.services.sql as never,
            owner.user.tenantId,
            "knowledge_document_chunks.text",
            c.text,
          ),
        ),
      );
      return { all: plain.join("\n"), tsv: chunks.map((c) => c.tsv).join(" "), id };
    };
    // The installations stay, with their companies; the people and their addresses are gone, also from the search.
    const anlagen = await texts("anlagen.md");
    expect(anlagen.all).toContain("| A-100 | Müller GmbH | [Person 1] | 400 V |");
    expect(anlagen.all).toContain("| A-200 | Beispiel AG | [Person 2] | 230 V |");
    expect(anlagen.all).toContain("ruft Herr [Person 1] an: [email], [phone]. [Person 2] prüft monatlich.");
    expect(anlagen.all).not.toMatch(/Max|Weber|mueller@|1234567/);
    expect(anlagen.tsv).not.toMatch(/weber|max/);
    const detail = (await call(owner.token, "GET", `/v1/admin/knowledge/documents/${anlagen.id}`)).json().document;
    expect(detail).toMatchObject({
      people: "mentions",
      personalData: false,
      redactions: { cells: 2, emails: 1, phones: 1, partial: false },
      cutPassages: 0,
    });
    expect(detail.summary).not.toMatch(/Max|Weber/);
    // A passage on someone's health goes whole; the rest of the plan stays.
    const schichten = await texts("schichten.md");
    expect(schichten.all).toContain("Herr [Person 1] übernimmt die Frühschicht");
    expect(schichten.all).toContain("[removed]");
    expect(schichten.all).not.toMatch(/Berg|krank/);
    // Named surely along the way: the people go too (ADR 0491), the instruction stays.
    const anleitung = (await texts("anleitung.md")).all;
    expect(anleitung).toContain("Fragen an Herr [Person 1]. Öl alle 500 Stunden wechseln.");
    expect(anleitung).not.toMatch(/Paul|Klein/);
    const [searches] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from ai_usage where tenant_id = ${owner.user.tenantId} and feature = 'knowledge_people'`;
    expect(searches!.n).toBe(3);
  });

  it("skips a document left out from then on, and processes one anyway on request (ADR 0494)", async () => {
    const markdown =
      "# Bewerbung\n\nBewerbung als Technikerin von Frau Anna Koch, anna.koch@example.com. Erfahrung mit Pumpen und Filtern.";
    const { owner, token, source } = await withDocuments([{ id: "bewerbung.md", markdown }]);
    await drain();
    const doc = async () => {
      const id = (await list(owner.token)).documents[0]!.id;
      return (await call(owner.token, "GET", `/v1/admin/knowledge/documents/${id}`)).json().document as {
        id: string;
        status: string;
        statusReason: string | null;
        handling: string;
        handlingByRules: boolean;
        stage: string | null;
        passages: number;
      };
    };
    // Left out by the rules: ticked to be skipped, by them, and done with.
    let d = await doc();
    expect(d).toMatchObject({
      status: "excluded",
      statusReason: "personal_data",
      handling: "skip",
      handlingByRules: true,
    });
    expect(d.stage).toBeNull();
    // A change in the source doesn't bring it back, and content sent anyway isn't taken.
    await call(token, "POST", connectorPaths.documents(source.id), {
      documents: [{ externalId: "bewerbung.md", path: "/docs/bewerbung.md", title: "bewerbung.md", etag: "2" }],
    });
    expect((await doc()).status).toBe("excluded");
    const refused = await call(token, "PUT", connectorPaths.content(source.id, "bewerbung.md"), {
      type: "document",
      version: 1,
      markdown,
    });
    expect([refused.statusCode, refused.json().error]).toEqual([409, "document_skipped"]);

    // Processed anyway: read again, the people removed, and a result.
    const forced = await call(owner.token, "POST", `/v1/admin/knowledge/documents/${d.id}/handling`, {
      handling: "force",
    });
    expect(forced.json()).toEqual({ handling: "force", status: "awaiting_content" });
    await call(token, "PUT", connectorPaths.content(source.id, "bewerbung.md"), {
      type: "document",
      version: 1,
      markdown,
    });
    await drain();
    d = await doc();
    expect(d).toMatchObject({ status: "ready", statusReason: null, handling: "force", handlingByRules: false });
    const [chunk] = await ctx.services.sql<{ text: string }[]>`
      select text from knowledge_document_chunks where document_id = ${d.id} order by seq limit 1`;
    const text = await ctx.services.keyring.decrypt(
      ctx.services.sql as never,
      owner.user.tenantId,
      "knowledge_document_chunks.text",
      chunk!.text,
    );
    expect(text).toContain("Erfahrung mit Pumpen und Filtern");
    expect(text).not.toMatch(/Anna|Koch|anna\.koch@/);

    // Skipped by an administrator: its passages go at once.
    await call(owner.token, "POST", `/v1/admin/knowledge/documents/${d.id}/handling`, { handling: "skip" });
    d = await doc();
    expect(d).toMatchObject({ status: "excluded", statusReason: "skipped_by_admin", handling: "skip", passages: 0 });
    // Analysed again on purpose: the rules decide again.
    await call(owner.token, "POST", `/v1/admin/knowledge/documents/${d.id}/decision`, { decision: "reanalyse" });
    expect((await doc()).handling).toBe("auto");
    const [audits] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where tenant_id = ${owner.user.tenantId} and action = 'knowledge.document_handling'`;
    expect(audits!.n).toBe(2);
  });

  it("reads a document that hangs again on request, from its source (ADR 0494)", async () => {
    const { owner, token, source } = await withDocuments([
      { id: "hangs.md", markdown: "# Ölwechsel\n\nÖl alle 500 Stunden wechseln." },
    ]);
    // It hangs mid-analysis: claimed, leased, at a stage, with a job still there.
    const [d] = await ctx.services.sql<{ id: string }[]>`
      update knowledge_documents set status = 'pending', stage = 'people', locked_until = now() + interval '1 hour', attempts = 3
      where tenant_id = ${owner.user.tenantId} returning id`;
    const res = await call(owner.token, "POST", `/v1/admin/knowledge/documents/${d!.id}/reread`, {});
    expect(res.json()).toEqual({ status: "awaiting_content" });
    const [row] = await ctx.services.sql<
      {
        status: string;
        stage: string | null;
        lockedUntil: Date | null;
        attempts: number;
        etag: string;
        syncAsked: Date | null;
      }[]
    >`
      select d.status, d.stage, d.locked_until, d.attempts, d.etag, s.sync_requested_at as sync_asked
      from knowledge_documents d join knowledge_sources s on s.id = d.source_id where d.id = ${d!.id}`;
    expect(row).toMatchObject({ status: "awaiting_content", stage: null, lockedUntil: null, attempts: 0, etag: "" });
    expect(row!.syncAsked).not.toBeNull();
    // The source sends it again and it is analysed anew.
    await call(token, "PUT", connectorPaths.content(source.id, "hangs.md"), {
      type: "document",
      version: 1,
      markdown: "# Ölwechsel\n\nÖl alle 500 Stunden wechseln.",
    });
    await drain();
    expect((await list(owner.token)).documents[0]).toMatchObject({ status: "ready" });
    const [audits] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where tenant_id = ${owner.user.tenantId} and action = 'knowledge.document_reread'`;
    expect(audits!.n).toBe(1);
  });
});

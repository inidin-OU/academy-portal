// The analysis agent finding names (read live, the local finder, the model), waiting for budget and time
// limits, and proposing topics; one part of the knowledge connector tests (knowledge.test.ts).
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
import { FakeProvider } from "../src/ai/fake.js";
import type { JsonRequest } from "../src/ai/provider.js";
import { KnowledgeJobRunner } from "../src/knowledge/topics.js";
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

  it("shows a document searched only with its names, read live from the source, and never to courses (ADR 0495)", async () => {
    const owner = await organisation();
    const { connector: created, token } = await connector(owner.token);
    const c = await FakeConnector.connect(token);
    await c.until(() => c.messages.some((m) => m.op === "welcome"));
    const source = (
      await call(owner.token, "POST", "/v1/admin/knowledge/sources", {
        connectorId: created.id,
        name: "Directory",
        settings: { folder: "/docs" },
      })
    ).json().source;
    const markdown =
      "# Ansprechpartner IT\n\n| Bereich | Ansprechpartner |\n|---|---|\n| Netzwerk | Max Müller |\n| Drucker | Erika Weber |";
    await call(token, "POST", connectorPaths.documents(source.id), {
      documents: [
        {
          externalId: "kontakte.md",
          path: "/docs/kontakte.md",
          title: "kontakte.md",
          etag: "1",
          restricted: true,
          access: { readers: [{ kind: "everyone", system: "org", id: "org" }] },
        },
      ],
    });
    await call(token, "PUT", connectorPaths.content(source.id, "kontakte.md"), {
      type: "document",
      version: 1,
      markdown,
    });
    await drain();
    const id = (await list(owner.token)).documents[0]!.id;
    await call(owner.token, "POST", `/v1/admin/knowledge/documents/${id}/handling`, { handling: "search_only" });
    await drain();
    expect((await list(owner.token)).documents[0]).toMatchObject({ status: "ready" });

    c.handler = async (method, params) => {
      expect(method).toBe("fetch");
      await ctx.app.inject({
        method: "PUT",
        url: connectorPaths.fetchResult(params.requestId as string),
        headers: { ...bearer(token), "content-type": "text/markdown" },
        payload: Buffer.from(markdown),
      });
      return { uploaded: true };
    };
    const search = async (lookup: boolean) =>
      (await call(owner.token, "GET", `/v1/knowledge/search?q=Netzwerk${lookup ? "&lookup=true" : ""}`)).json()
        .hits as { text: string; names?: string }[];
    // Looked up: the passage as the source has it, with the names, for this hit only.
    const [hit] = await search(true);
    expect(hit).toMatchObject({ names: "live" });
    expect(hit!.text).toContain("|Netzwerk|Max Müller|");
    expect(hit!.text).not.toContain("[Person");
    // What the portal keeps has no names; material for a course doesn't see the document at all.
    expect(await search(false)).toEqual([]);
    const [kept] = await ctx.services.sql<{ text: string }[]>`
      select text from knowledge_document_chunks where document_id = ${id} limit 1`;
    const plain = await ctx.services.keyring.decrypt(
      ctx.services.sql as never,
      owner.user.tenantId,
      "knowledge_document_chunks.text",
      kept!.text,
    );
    expect(plain).not.toMatch(/Müller|Weber/);
    const [audits] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where tenant_id = ${owner.user.tenantId} and action = 'knowledge.live_names_read'`;
    expect(audits!.n).toBe(1);
    c.ws.close();
  });

  it("finds the people of a long document with the local name finder, without the model (ADR 0470)", async () => {
    // Over three search batches: the finder alone reads it; Jonas Brandt is only in the last passage.
    const filler = "Die Pumpe wurde geprüft und der Filter gewechselt, der Druck lag bei 4,2 bar. ".repeat(10);
    const sections = Array.from({ length: 50 }, (_, i) => `## Bericht ${i + 1}\n\n${filler}`);
    sections.push("## Abschluss\n\nDie Abnahme machte Techniker Jonas Brandt.");
    const markdown = `# Wartungsberichte\n\nUnklar, wen alles es nennt; Fragen an Herr Paul Klein.\n\n${sections.join("\n\n")}`;
    const asked: string[][] = [];
    const finder: NameFinder = {
      async find(language, texts) {
        asked.push([language ?? "", String(texts.length)]);
        return texts.map((t) => [...t.matchAll(/Jonas Brandt|Paul Klein/g)].map((m) => m[0]));
      },
    };
    const { owner } = await withDocuments([{ id: "berichte.md", markdown }]);
    await drain(finder);
    const [doc] = (await list(owner.token)).documents;
    expect([doc!.status, doc!.statusReason]).toEqual(["ready", null]);
    // Once before the analysis, for its title and excerpt (ADR 0479), once for all passages.
    expect(asked).toEqual([
      ["", "1"],
      ["de", "52"],
    ]);
    const chunks = await ctx.services.sql<{ text: string }[]>`
      select text from knowledge_document_chunks where document_id = ${doc!.id} order by seq
    `;
    const all = (
      await Promise.all(
        chunks.map((c) =>
          ctx.services.keyring.decrypt(
            ctx.services.sql as never,
            owner.user.tenantId,
            "knowledge_document_chunks.text",
            c.text,
          ),
        ),
      )
    ).join("\n");
    expect(all).toContain("Die Abnahme machte Techniker [Person 2].");
    expect(all).not.toMatch(/Brandt|Klein/);
    const detail = (await call(owner.token, "GET", `/v1/admin/knowledge/documents/${doc!.id}`)).json().document;
    expect(detail.redactions).toMatchObject({ names: 2, partial: false });
    const [searches] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from ai_usage where tenant_id = ${owner.user.tenantId} and feature = 'knowledge_people'`;
    expect(searches!.n).toBe(0);
  });

  it("lets the organisation's model search when the name finder doesn't answer (ADR 0470)", async () => {
    const down: NameFinder = {
      async find() {
        throw new Error("connection refused");
      },
    };
    const { owner } = await withDocuments([
      { id: "plan.md", markdown: "# Plan\n\nUnklar: Herr Tom Berg übernimmt die Frühschicht." },
    ]);
    await drain(down);
    const [doc] = (await list(owner.token)).documents;
    expect(doc!.status).toBe("ready");
    const detail = (await call(owner.token, "GET", `/v1/admin/knowledge/documents/${doc!.id}`)).json().document;
    expect(detail.redactions).toMatchObject({ names: 1, partial: false });
    const [searches] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from ai_usage where tenant_id = ${owner.user.tenantId} and feature = 'knowledge_people'`;
    expect(searches!.n).toBe(1);
  });

  it("waits for the next day when the organisation's AI budget is used up", async () => {
    const { owner } = await withDocuments([{ id: "a.md", markdown: "# Guide\n\nHow to book a room." }]);
    await ctx.services.sql`update tenants set ai_daily_token_budget = 1 where id = ${owner.user.tenantId}`;
    await ctx.services.sql`
      insert into ai_usage (tenant_id, feature, provider, model, input_tokens) values (${owner.user.tenantId}, 'mentor', 'fake', 'fake', 10)
    `;
    await drain();
    const [doc] = await ctx.services.sql<{ status: string; attempts: number; later: boolean }[]>`
      select status, attempts, run_after > now() + interval '1 minute' as later from knowledge_documents d
      join knowledge_sources s on s.id = d.source_id where s.tenant_id = ${owner.user.tenantId}
    `;
    expect(doc).toEqual({ status: "pending", attempts: 0, later: true });
    expect((await list(owner.token)).documents[0]!.statusReason).toBe("budget_exhausted");
  });

  it("says why a document waits when a model call timed out, and gives up on one no attempt finishes (test of 27.11.)", async () => {
    const slip = "# Entgeltabrechnung\n\n| Feld | Wert |\n|---|---|\n| Personalnummer | 004711 |";
    const { owner } = await withDocuments([{ id: "abrechnung.md", markdown: slip }]);
    await ctx.services.sql`update tenants set knowledge_protection = 'on' where id = ${owner.user.tenantId}`;
    /** A review model on a slow server: every call runs into its time limit. */
    class SlowModel extends FakeProvider {
      readonly limits: (number | undefined)[] = [];
      override async generateJson<T>(req: JsonRequest<T>): Promise<never> {
        this.limits.push(req.timeoutMs);
        throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
      }
    }
    const slow = new SlowModel();
    await drain(null, async () => ({ kind: "ready", provider: slow }));
    let [doc] = (await list(owner.token)).documents;
    expect([doc!.status, doc!.statusReason]).toEqual(["pending", "analysis_timeout_retrying"]);
    // Every call had a time limit: no call can hold the worker and the documents behind it.
    expect(slow.limits.length).toBeGreaterThan(0);
    expect(slow.limits.every((ms) => ms !== undefined && ms > 0 && ms <= 5 * 60_000)).toBe(true);
    // Claimed again and again without finishing (its worker was stopped each time): given up, with a reason.
    await ctx.services
      .sql`update knowledge_documents set attempts = 7, run_after = now(), locked_until = null where id = ${doc!.id}`;
    await drain(null, async () => ({ kind: "ready", provider: slow }));
    [doc] = (await list(owner.token)).documents;
    expect([doc!.status, doc!.statusReason]).toEqual(["failed", "analysis_timeout"]);
  });
  it("proposes topics once the first documents are through; confirmed ones become skills and documents are filed under them", async () => {
    const { owner } = await withDocuments([
      { id: "trips.md", markdown: "# Travel policy\n\nBook trains for business travel." },
      { id: "claims.md", markdown: "# Claims\n\nSubmit expenses with receipts within a month." },
      { id: "first-week.md", markdown: "# Working here\n\nYour first week: working here explained." },
    ]);
    await drain();
    const jobs = new KnowledgeJobRunner({
      sql: ctx.services.sql,
      keyring: ctx.services.keyring,
      gateway: ctx.services.ai,
      log: quiet,
    });
    const drainJobs = async () => {
      for (let i = 0; i < 50 && (await jobs.processNext()); i++);
    };
    await drainJobs();

    const list = async () =>
      (await call(owner.token, "GET", "/v1/admin/knowledge/topics")).json() as {
        topics: {
          id: string;
          name: string;
          status: string;
          parentId: string | null;
          skillId: string | null;
          documents: number;
        }[];
        jobs: { kind: string; status: string }[];
      };
    let topics = (await list()).topics;
    const named = (n: string) => topics.find((t) => t.name === n)!;
    expect(topics.every((t) => t.status === "proposed")).toBe(true);
    expect(named("Expenses").parentId).toBe(named("Travel").id);
    expect(named("Working Here")).toBeDefined();
    expect((await list()).jobs).toContainEqual({ kind: "taxonomy", status: "done", updatedAt: expect.any(String) });

    // Edit, then confirm: topics become skills, documents are filed again.
    const general = named("General");
    await call(owner.token, "PATCH", `/v1/admin/knowledge/topics/${general.id}`, {
      mergeInto: named("Working Here").id,
    });
    expect(
      (
        await call(owner.token, "PATCH", `/v1/admin/knowledge/topics/${named("Travel").id}`, {
          parentId: named("Expenses").id,
        })
      ).json().error,
    ).toBe("topic_parent_invalid");
    expect((await call(owner.token, "POST", "/v1/admin/knowledge/topics", { name: "travel" })).json().error).toBe(
      "topic_exists",
    );
    const confirmed = (await call(owner.token, "POST", "/v1/admin/knowledge/topics/confirm", {})).json();
    expect(confirmed.confirmed).toBe(3);
    const skills = await ctx.services.sql<
      { key: string; name: string }[]
    >`select key, name from skills where tenant_id = ${owner.user.tenantId} order by key`;
    expect(skills.map((k) => k.key)).toEqual(expect.arrayContaining(["expenses", "travel", "working-here"]));
    await drainJobs();
    topics = (await list()).topics;
    expect(topics.every((t) => t.status === "confirmed" && t.skillId)).toBe(true);
    expect(named("Travel").documents).toBe(1);
    expect(named("Expenses").documents).toBe(1);
    expect(named("Working Here").documents).toBe(1);

    // A confirmed topic's skill follows its name; new topics are confirmed right away now.
    await call(owner.token, "PATCH", `/v1/admin/knowledge/topics/${named("Travel").id}`, { name: "Business Travel" });
    const [skill] = await ctx.services.sql<
      { name: string }[]
    >`select name from skills where id = ${named("Travel").skillId}`;
    expect(skill!.name).toBe("Business Travel");
    expect(
      (await call(owner.token, "POST", "/v1/admin/knowledge/topics", { name: "Safety" })).json().topic,
    ).toMatchObject({ status: "confirmed", skillId: expect.any(String) });

    const map = (await call(owner.token, "GET", "/v1/admin/knowledge/map")).json();
    expect(map.totals).toMatchObject({ documents: 3, ready: 3 });
    const travel = map.topics.find((t: { name: string }) => t.name === "Business Travel");
    expect(travel).toMatchObject({
      documents: 1,
      highValue: 1,
      stale: 0,
      review: 0,
      types: { policy: 1 },
      sources: ["Docs"],
    });
    expect(map.unfiled).toBe(0);
    expect(map.usage.calls).toBeGreaterThan(3);

    expect((await call(owner.token, "POST", "/v1/admin/knowledge/topics/propose")).statusCode).toBe(202);
    expect((await call(owner.token, "POST", "/v1/admin/knowledge/topics/propose")).json().error).toBe("job_running");
  });
});

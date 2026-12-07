// An organisation's topic translated on its own DeepL account only (ADR 0266); the platform's topics in
// other languages are in kits-translate.test.ts.
import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CreateKitTopicRequest,
  CreateKitVersionRequest,
  SaveKitBlockRequest,
  SaveKitCompetenciesRequest,
  SaveKitModuleRequest,
  SaveKitProjectRequest,
  type KitJobView,
} from "@academy/contracts";
import { KitFactory, kitJob } from "../src/kits/factory.js";
import { createTopic, createVersion, saveBlock, saveCompetencies, saveModule, saveProject } from "../src/kits/store.js";
import { kitDeepL } from "../src/kits/translate.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { body, claimsCheck, picker, spanish } from "./kits-translate-fixtures.js";

let ctx: TestContext;
let deeplServer: Server;
/** The organisation's DeepL key; the fake DeepL answers only to it and notes every key it was called with. */
const ORG_KEY = `org-deepl-${randomBytes(4).toString("hex")}:fx`;
const keysSeen: string[] = [];
const orgTopics: string[] = [];
let topicId = "";
let languageTopicId = "";
const key = `git-translate-${randomBytes(3).toString("hex")}`;

// ── The platform's topics, kept as the admin console keeps them: no owner, no person ──

const sql = () => ctx.services.sql;
const platformTopic = (body: object) => createTopic(sql(), CreateKitTopicRequest.parse(body), null, null);
const competencies = (id: string, list: object[]) =>
  saveCompetencies(sql(), id, SaveKitCompetenciesRequest.parse({ competencies: list }).competencies);
const block = (id: string, k: string, body: object) => saveBlock(sql(), id, k, SaveKitBlockRequest.parse(body));
const version = (id: string, k: string, body: object) =>
  createVersion(sql(), id, k, CreateKitVersionRequest.parse(body), null);

/** DeepL over HTTP: "translates" by prefixing the target language; only the organisation's key gets an answer. */
function fakeDeepLServer(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      keysSeen.push(String(req.headers.authorization ?? ""));
      if (req.headers.authorization !== `DeepL-Auth-Key ${ORG_KEY}`) return json(403, { message: "wrong key" });
      if (req.url === "/v2/usage") return json(200, { character_count: 0, character_limit: 500000 });
      if (req.url === "/v2/translate") {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { text: string[]; target_lang: string };
        return json(200, {
          translations: body.text.map((t) => ({ detected_source_language: "DE", text: `${body.target_lang}:${t}` })),
        });
      }
      json(404, { message: "not found" });
    });
  });
}

/** A topic with one block in a module and a project, as the platform's and the organisations' topics have it. */
async function setUpTopic(id: string): Promise<void> {
  await competencies(id, [
    {
      key: "commit",
      title: "Stände festhalten",
      observable: "hält einen Stand mit einer Nachricht fest",
      level: "beginner",
      evidence: "ein Commit im Verlauf",
    },
  ]);
  await block(id, "commit", { title: "Commits", competencies: [{ key: "commit" }] });
  await saveModule(
    sql(),
    id,
    "basics",
    SaveKitModuleRequest.parse({
      title: "Grundlagen",
      goal: "Stände festhalten",
      blocks: ["commit"],
      finalTask: { title: "Erster Commit", task: "Halte deinen ersten Stand fest." },
    }),
  );
  await saveProject(
    sql(),
    id,
    "app",
    SaveKitProjectRequest.parse({
      title: "Mein Repository",
      summary: "Ein eigenes Projekt unter Versionskontrolle",
      spec: "Ein Repository mit drei Commits.",
      milestones: [
        {
          key: "first",
          title: "Der erste Commit",
          goal: "Der Verlauf zeigt einen Commit",
          competencies: ["commit"],
          tests: [],
        },
      ],
    }),
  );
}

beforeAll(async () => {
  deeplServer = fakeDeepLServer();
  await new Promise<void>((r) => deeplServer.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({ deeplUrl: `http://127.0.0.1:${(deeplServer.address() as AddressInfo).port}` });

  topicId = await platformTopic({ key, title: "Git im Alltag", language: "de" });
  await setUpTopic(topicId);
  await approvedBase(1);

  languageTopicId = await platformTopic({
    key: `${key}-es`,
    title: "Spanisch A1",
    language: "de",
    targetLanguage: "es",
    cefr: "A1",
  });
  await competencies(languageTopicId, [
    {
      key: "greet",
      title: "Grüßen",
      observable: "grüßt und stellt sich vor",
      level: "beginner",
      evidence: "ein kurzer Dialog",
    },
  ]);
  await block(languageTopicId, "saludos", { title: "Saludos", competencies: [{ key: "greet" }] });
  const greeting = await version(languageTopicId, "saludos", {
    author: { provider: "anthropic", model: "writer" },
    body: spanish,
  });
  await ctx.services.sql`update kit_block_versions set status = 'approved', approved_at = now() where id = ${greeting}`;
});
afterAll(async () => {
  const sql = ctx.services.sql;
  for (const id of [topicId, languageTopicId, ...orgTopics]) {
    await sql`delete from kit_jobs where topic_id = ${id}`;
    await sql`delete from kit_projects where topic_id = ${id}`;
    await sql`delete from kit_modules where topic_id = ${id}`;
    await sql`delete from kit_blocks where topic_id = ${id}`;
    await sql`delete from kit_topics where id = ${id}`;
  }
  await ctx.close();
  await new Promise((r) => deeplServer.close(r));
});

/** A new base version of the block, approved with its claims proven (as the factory leaves it). */
async function approvedBase(n: number, topic = topicId): Promise<string> {
  const id = await version(topic, "commit", { author: { provider: "anthropic", model: "writer" }, body: body(n) });
  const [v] = await ctx.services.sql<{ bodyHash: string }[]>`select body_hash from kit_block_versions where id = ${id}`;
  await ctx.services
    .sql`update kit_block_versions set status = 'approved', approved_at = now(), checks = ${ctx.services.sql.json(claimsCheck(v!.bodyHash) as never)} where id = ${id}`;
  return id;
}

async function drain(f: KitFactory, jobId: string): Promise<KitJobView> {
  for (let i = 0; i < 20; i++) {
    const job = await kitJob(ctx.services.sql, jobId);
    if (!["queued", "running"].includes(job.status)) return job;
    await f.processNext(jobId);
  }
  throw new Error("the job didn't finish");
}

describe("an organisation's topic on its own DeepL account (ADR 0266)", () => {
  it("is refused without the organisation's DeepL, never sent to the platform's, and translated with its own once connected", async () => {
    const org = await signup(ctx.app);
    const call = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
      ctx.app.inject({ method, url, headers: bearer(org.token), ...(payload ? { payload } : {}) });
    const id = await createTopic(
      sql(),
      CreateKitTopicRequest.parse({ key: `${key}-org`, title: "Git bei uns", language: "de" }),
      null,
      org.user.tenantId,
    );
    orgTopics.push(id);
    await setUpTopic(id);
    await approvedBase(1, id);
    const jobs = async () =>
      (
        await sql()<
          { n: number }[]
        >`select count(*)::int as n from kit_jobs where topic_id = ${id} and kind = 'translate'`
      )[0]!.n;

    // No DeepL of its own: refused with what to do, on both ways in, and no job is made.
    const view = await call("GET", `/v1/admin/kits/${id}/translations`);
    expect(view.statusCode, view.body).toBe(200);
    expect(view.json()).toMatchObject({ deepl: false, via: "deepl" });
    const refused = await call("POST", `/v1/admin/kits/${id}/translations`, { language: "en" });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe("kit_deepl_not_connected");
    const items = [
      { part: "basics", module: "basics" },
      { part: "project", milestone: "first" },
    ];
    const composed = await call("POST", `/v1/admin/kits/${id}/projects/app/compositions`, {
      items,
      language: "en",
      translate: true,
      costCap: 5,
    });
    expect(composed.statusCode).toBe(409);
    expect(composed.json().error).toBe("kit_deepl_not_connected");
    expect(await jobs()).toBe(0);
    // The factory's DeepL for it is none, whatever the platform has.
    const resolve = kitDeepL({ sql: sql(), keyring: ctx.services.keyring, kms: ctx.services.kms, config: ctx.config });
    expect(await resolve(org.user.tenantId)).toBeNull();

    // Connected: the topic is translated, and DeepL is only ever called with the organisation's key.
    expect((await call("PUT", "/v1/admin/integrations/deepl", { apiKey: ORG_KEY })).statusCode).toBe(200);
    expect((await call("GET", `/v1/admin/kits/${id}/translations`)).json()).toMatchObject({ deepl: true });
    const started = await call("POST", `/v1/admin/kits/${id}/projects/app/compositions`, {
      items,
      language: "en",
      translate: true,
      costCap: 5,
    });
    expect(started.statusCode, started.body).toBe(202);
    keysSeen.length = 0;
    const f = new KitFactory({
      sql: sql(),
      pick: picker({ translate: () => ({ problems: [], notes: "" }) }),
      sandbox: null,
      deepl: resolve,
      read: () => Promise.resolve(null),
      search: null,
      log: { error: () => {} },
    });
    const jobId = (started.json().job as KitJobView).id;
    expect(await f.processNext(randomUUID())).toBe(false);
    expect((await kitJob(sql(), jobId)).status).toBe("queued");
    const job = await drain(f, jobId);
    expect(job.status, JSON.stringify(job.log)).toBe("done");
    expect(keysSeen.length).toBeGreaterThan(0);
    expect(new Set(keysSeen)).toEqual(new Set([`DeepL-Auth-Key ${ORG_KEY}`]));
    const [t] = await sql()<
      { text: string }[]
    >`select text from kit_translations where topic_id = ${id} and language = 'en' and kind = 'module' and ref = 'basics' and field = 'title'`;
    expect(t!.text).toMatch(/^EN-GB:/);
  });
});

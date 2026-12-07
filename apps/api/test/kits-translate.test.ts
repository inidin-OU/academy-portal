import { createPublicTranslationTestApp } from "./public-fixtures.js";
// The platform's topics in other languages through DeepL and the kit factory (ADR 0241, 0248, 0256); an
// organisation's topic on its own DeepL account is in kits-translate-organisation.test.ts.
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ComposeKitCourseRequest,
  CreateKitTopicRequest,
  CreateKitVersionRequest,
  SaveKitBlockRequest,
  SaveKitCompetenciesRequest,
  SaveKitModuleRequest,
  SaveKitProjectRequest,
  StartKitTranslationRequest,
  type KitBlockBody,
  type KitJobView,
  type KitTranslationsView,
} from "@academy/contracts";
import type { DeepL } from "../src/integrations/deepl.js";
import { KitFactory, kitJob } from "../src/kits/factory.js";
import { scriptedLlm, type ScriptedAnswers } from "./scripted-llm.js";
import type { KitModelPicker } from "../src/kits/models.js";
import {
  composeCourse,
  compositionView,
  createTopic,
  createVersion,
  saveBlock,
  saveCompetencies,
  saveModule,
  saveProject,
} from "../src/kits/store.js";
import { composeInLanguage, startKitTranslation, translationsView } from "../src/kits/translate.js";
import { type TestContext } from "./helpers.js";
import { body, claimsCheck, fakeDeepl, FENCE, picker, spanish } from "./kits-translate-fixtures.js";

/**
 * A topic in other languages (ADR 0241). The platform's topics on the platform's DeepL key: the
 * admin console keeps them in the kit tables; here they are set up and their translations
 * started through the same store functions, and the factory does the rest.
 */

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
/** A translation job, as the admin console starts one; the factory here works it. */
const translate = (id: string, body: object) =>
  startKitTranslation(sql(), id, StartKitTranslationRequest.parse(body), null);
/** A course composed from the project, in a language; with `translate`, a translation job first (ADR 0248). */
async function compose(body: object): Promise<{ compositionId: string } | { jobId: string }> {
  const { items, language, translate: first, costCap } = ComposeKitCourseRequest.parse(body);
  return first && language
    ? composeInLanguage(sql(), topicId, { projectKey: "app", items, language, by: null, costCap })
    : { compositionId: await composeCourse(sql(), topicId, { key: "app", items, by: null, language }) };
}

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
  ctx = await createPublicTranslationTestApp({
    deeplUrl: `http://127.0.0.1:${(deeplServer.address() as AddressInfo).port}`,
  });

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

const factory = (pick: KitModelPicker, deepl: DeepL) =>
  new KitFactory({
    sql: ctx.services.sql,
    pick,
    sandbox: null,
    deepl: () => Promise.resolve(deepl),
    read: () => Promise.resolve(null),
    search: null,
    log: { error: () => {} },
  });

async function drain(f: KitFactory, jobId: string): Promise<KitJobView> {
  for (let i = 0; i < 20; i++) {
    const job = await kitJob(ctx.services.sql, jobId);
    if (!["queued", "running"].includes(job.status)) return job;
    await f.processNext(jobId);
  }
  throw new Error("the job didn't finish");
}

/** Where each language stands, with DeepL's figures when the platform has a key (as the console shows it). */
async function view(id = topicId): Promise<KitTranslationsView> {
  const [d] = await ctx.services.sql<{ on: boolean }[]>`select exists (select 1 from platform_deepl) as on`;
  return translationsView(ctx.services.sql, id, d?.on ?? false);
}
const english = async () => (await view()).languages.find((l) => l.language === "en")!;

describe("a topic in other languages (ADR 0241)", () => {
  it("shows every other language with what is missing and what it would cost", async () => {
    const v = await view();
    expect(v).toMatchObject({ language: "de", translatable: 1 });
    // The languages in use (contracts/languages.ts), without the topic's own.
    expect(v.languages.map((l) => l.language)).toEqual(["en", "fr", "es", "it", "et"]);
    expect(v.languages.some((l) => l.language === "de")).toBe(false);
    const en = v.languages.find((l) => l.language === "en")!;
    expect(en).toMatchObject({ blocks: { current: 0, draft: 0, stale: 0, missing: 1 }, running: false });
    expect(en.texts.missing).toBeGreaterThanOrEqual(6);
    expect(en.estimate.chars).toBeGreaterThan(300);
    expect(en.estimate.eur).toBeGreaterThan(0);
  });

  it("refuses the topic's own language, and a language course explained in the language it teaches", async () => {
    await expect(translate(topicId, { language: "de" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(translate(languageTopicId, { language: "es" })).rejects.toMatchObject({
      code: "kit_translation_language_taught",
    });
  });

  it("translates the approved blocks and the topic's texts, keeps code as it is, carries the proofs over and approves", async () => {
    const jobId = await translate(topicId, { language: "en", costCap: 5 });
    await expect(translate(topicId, { language: "en" })).rejects.toMatchObject({ code: "kit_job_running" });
    expect((await english()).running).toBe(true);

    const { deepl, calls } = fakeDeepl();
    const checked: string[] = [];
    const job = await drain(
      factory(
        picker({ translate: (p) => (checked.push(p), { problems: [], notes: "says what the original says" }) }),
        deepl,
      ),
      jobId,
    );
    expect(job).toMatchObject({ status: "done", kind: "translate" });
    expect(job.log.map((l) => l.stage)).toEqual(["collect", "blocks", "texts", "texts", "done"]);
    expect(job.costEur).toBeGreaterThan(0);
    expect(job.models.translate).toMatchObject({ provider: "openai", calls: 2 });
    // German into British English, the polite form where DeepL has one (English has none), with the course as context.
    expect(calls[0]!.opts).toMatchObject({ target: "EN-GB", source: "DE", xml: true, quality: true });
    expect(calls[0]!.opts.formality).toBeUndefined();
    expect(calls[0]!.opts.context).toContain("Git im Alltag");
    // The code block never went to DeepL; inline code and addresses went protected.
    expect(calls.flatMap((c) => c.texts).some((t) => t.includes("Erster Stand"))).toBe(false);
    expect(calls.flatMap((c) => c.texts).some((t) => t.includes("<x>`git commit`</x>"))).toBe(true);
    expect(checked[0]).toContain("Original:");

    const [t] = await ctx.services.sql<
      {
        status: string;
        body: KitBlockBody;
        checks: Record<string, { passed: boolean; by: { provider: string } | null; notes: string }>;
        author: { provider: string };
      }[]
    >`
      select v.status, v.body, v.checks, v.author from kit_block_versions v join kit_blocks b on b.id = v.block_id
      where b.topic_id = ${topicId} and v.variant = 'translation' and v.language = 'en'
    `;
    expect(t).toMatchObject({ status: "approved", author: { provider: "DeepL" } });
    expect(t!.body.explanation).toContain(FENCE);
    expect(t!.body.explanation).toMatch(/^EN:/);
    expect(t!.body.questions[0]).toMatchObject({ prompt: "EN:Was hält ein Commit fest?", correct: [0] });
    expect(t!.body.claims[0]).toMatchObject({
      key: "commit",
      sentence: "EN:Ein Commit speichert einen Stand des Projekts.",
      sourceUrl: "https://git-scm.com/docs/git-commit",
    });
    expect(t!.body.sources).toEqual(body(1).sources);
    expect(t!.checks.review).toMatchObject({ passed: true, by: { provider: "openai" } });
    expect(t!.checks.claims!.notes).toMatch(/^From the base version/);

    const [m] = await ctx.services.sql<
      { text: string }[]
    >`select text from kit_translations where topic_id = ${topicId} and language = 'en' and kind = 'module' and ref = 'basics' and field = 'finalTask.task'`;
    expect(m!.text).toBe("EN:Halte deinen ersten Stand fest.");
    const en = await english();
    expect(en).toMatchObject({
      blocks: { current: 1, draft: 0, stale: 0, missing: 0 },
      texts: { stale: 0, missing: 0 },
      estimate: { chars: 0, eur: 0 },
      running: false,
    });
  });

  it("finds what is out of date, sends only that, and leaves a block the check still finds wrong to a person", async () => {
    await approvedBase(2);
    await ctx.services
      .sql`update kit_modules set title = 'Die Grundlagen' where topic_id = ${topicId} and key = 'basics'`;
    let en = await english();
    expect(en.blocks).toMatchObject({ current: 0, stale: 1 });
    expect(en.texts.stale).toBe(1);

    const jobId = await translate(topicId, { language: "en", costCap: 5 });
    const { deepl, calls } = fakeDeepl();
    const job = await drain(
      factory(
        picker({
          translate: (p) => ({
            problems: p.includes("### explanation")
              ? [
                  {
                    path: "explanation",
                    severity: "high",
                    problem: "„Stand“ is translated as a position, not a snapshot.",
                  },
                ]
              : [],
            notes: "",
          }),
        }),
        deepl,
      ),
      jobId,
    );
    expect(job.status).toBe("done");
    // Once more with the finding as context, then the frame: only the changed module title.
    const again = calls.find((c) => c.opts.context?.includes("A reviewer found"));
    expect(again?.opts.context).toContain("snapshot");
    expect(calls.at(-1)!.texts).toEqual(["Die Grundlagen"]);

    en = await english();
    expect(en.blocks).toMatchObject({ current: 0, draft: 1, stale: 0, missing: 0 });
    expect(en.texts).toMatchObject({ stale: 0, missing: 0 });
    const [d] = await ctx.services.sql<{ checks: { review: { passed: boolean; results: { note: string }[] } } }[]>`
      select v.checks from kit_block_versions v join kit_blocks b on b.id = v.block_id
      where b.topic_id = ${topicId} and v.variant = 'translation' and v.language = 'en' and v.status = 'draft'
    `;
    expect(d!.checks.review.passed).toBe(false);
    expect(d!.checks.review.results[0]!.note).toMatch(/^explanation: /);
  });

  it("composes a course in a language: translated first when it isn't yet, refused while a text is out of date (ADR 0248)", async () => {
    const items = [
      { part: "basics", module: "basics" },
      { part: "project", milestone: "first" },
    ];
    await expect(compose({ items, language: "fr" })).rejects.toMatchObject({
      code: "kit_version_missing",
      extra: { blocks: ["commit (translation, fr)"] },
    });

    // With `translate`: a job first, which composes the course at its end.
    const started = await compose({ items, language: "fr", translate: true, costCap: 5 });
    if (!("jobId" in started)) throw new Error("composed without translating first");
    const { deepl } = fakeDeepl();
    const job = await drain(factory(picker({ translate: () => ({ problems: [], notes: "" }) }), deepl), started.jobId);
    expect(job.status).toBe("done");
    expect(job.log.some((l) => l.note.includes("project app composed in"))).toBe(true);

    const [c] = await ctx.services.sql<{ id: string }[]>`
      select c.id from kit_compositions c join kit_projects p on p.id = c.project_id where p.topic_id = ${topicId} and c.status = 'current'
    `;
    const fr = await compositionView(ctx.services.sql, c!.id);
    expect(fr).toMatchObject({
      language: "fr",
      modules: [{ key: "basics", title: "EN:Die Grundlagen", goal: "EN:Stände festhalten" }],
    });
    expect(fr.items[0]!.block).toMatchObject({
      key: "commit",
      variant: "translation",
      language: "fr",
      status: "approved",
    });
    expect(fr.items[1]!.milestone).toMatchObject({
      key: "first",
      title: "EN:Der erste Commit",
      goal: "EN:Der Verlauf zeigt einen Commit",
    });

    // In the topic's own language: the base versions, as written.
    const de = await compositionView(
      ctx.services.sql,
      ((await compose({ items })) as { compositionId: string }).compositionId,
    );
    expect(de).toMatchObject({ language: "de", modules: [{ title: "Die Grundlagen" }] });
    expect(de.items[0]!.block).toMatchObject({ variant: "base", language: "de" });
    expect(de.items[1]!.milestone!.title).toBe("Der erste Commit");

    // A milestone changed since: its translation is out of date, and the course isn't composed with it.
    await ctx.services
      .sql`update kit_milestones set title = 'Der allererste Commit' where key = 'first' and project_id = (select id from kit_projects where topic_id = ${topicId} and key = 'app')`;
    await expect(compose({ items, language: "fr" })).rejects.toMatchObject({
      statusCode: 409,
      code: "kit_translation_missing",
      extra: { language: "fr", texts: ["milestone:app/first:title"] },
    });
  });

  it("writes a language course's explanations anew for speakers of another language, the language taught kept (ADR 0256)", async () => {
    const v = await view(languageTopicId);
    expect(v).toMatchObject({ via: "model", translatable: 1 });
    // Not into the language taught, nor the one it is explained in.
    expect(v.languages.map((l) => l.language)).toEqual(["en", "fr", "it", "et"]);

    const started = await translate(languageTopicId, { language: "en", costCap: 5 });
    const sent: string[] = [];
    const avoided: Record<string, string[]> = {};
    // The model writing it is anthropic's; the check must come from another provider.
    const pick: KitModelPicker = (task, avoid) => {
      avoided[task] = avoid;
      const provider = task === "adapt" ? "anthropic" : "openai";
      const answers: ScriptedAnswers = {
        adapt: (p) => (
          sent.push(p),
          {
            parts: [...p.matchAll(/^### (\S+)\n([\s\S]*?)(?=\n\n### |$(?![\s\S]))/gm)].map((m) => ({
              path: m[1]!,
              text: `EN:${m[2]!}`,
            })),
          }
        ),
        translate: () => ({ problems: [], notes: "the Spanish is as it was" }),
      };
      return Promise.resolve({ llm: scriptedLlm(answers, `${provider}-model`), provider, model: `${provider}-model` });
    };
    const { deepl, calls } = fakeDeepl();
    const job = await drain(factory(pick, deepl), started);
    expect(job.status).toBe("done");
    expect(calls).toHaveLength(0);
    expect(avoided.translate).toContain("anthropic");
    // The parts that are only Spanish never went to the model.
    expect(sent.join("\n")).not.toContain("flashcards.0.front");
    expect(sent.join("\n")).not.toContain("questions.0.options");

    const [t] = await ctx.services.sql<
      {
        status: string;
        body: KitBlockBody;
        author: { provider: string };
        checks: { review: { by: { provider: string } } };
      }[]
    >`
      select v.status, v.body, v.author, v.checks from kit_block_versions v join kit_blocks b on b.id = v.block_id
      where b.topic_id = ${languageTopicId} and v.variant = 'translation' and v.language = 'en'
    `;
    expect(t).toMatchObject({
      status: "approved",
      author: { provider: "anthropic" },
      checks: { review: { by: { provider: "openai" } } },
    });
    expect(t!.body.flashcards[0]).toEqual({ front: "Hola", back: "EN:Hallo" });
    expect(t!.body.questions[0]!.options).toEqual(["Buenos días", "Buenas noches"]);
    expect(t!.body.explanation).toMatch(/^EN:/);
  });
});

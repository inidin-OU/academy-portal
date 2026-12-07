import sharp from "sharp";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { CourseTranslationRunner } from "../src/integrations/course-translation.js";
import type { MediaPipeline } from "../src/media/pipeline.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { FIXTURE_VTT, drain, pipelineFor, uploadVideo } from "./media-helpers.js";

const KEY = "dl-good-key-1234:fx";
/** Texts DeepL was asked to translate, per request. */
const requests: { target_lang: string; text: string[]; tag_handling?: string; formality?: string }[] = [];
let documentUpload = "";
let documentPolls = 0;

/**
 * A DeepL double: "translates" by upper-casing everything outside <x> tags (what we protect) and
 * marking the target language, so tests can see what was translated and what was kept.
 */
function fakeDeepL(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (req.headers.authorization !== `DeepL-Auth-Key ${KEY}`)
        return json(403, { message: "Wrong endpoint. Use https://api.deepl.com" });
      if (req.url === "/v2/usage") return json(200, { character_count: 1200, character_limit: 500000 });
      if (req.url === "/v2/languages?type=source")
        return json(200, [
          { language: "DE", name: "German" },
          { language: "EN", name: "English" },
        ]);
      if (req.url === "/v2/languages?type=target")
        return json(200, [
          { language: "DE", name: "German", supports_formality: true },
          { language: "EN-GB", name: "English (British)", supports_formality: false },
        ]);
      if (req.url === "/v2/document") {
        documentUpload = Buffer.concat(chunks).toString("latin1");
        return json(200, { document_id: "doc1", document_key: "doc-key-1" });
      }
      if (req.url === "/v2/document/doc1") {
        if (JSON.parse(Buffer.concat(chunks).toString("utf8")).document_key !== "doc-key-1")
          return json(403, { message: "wrong key" });
        documentPolls++;
        return json(
          200,
          documentPolls === 1
            ? { document_id: "doc1", status: "translating", seconds_remaining: 5 }
            : { document_id: "doc1", status: "done", billed_characters: 42 },
        );
      }
      if (req.url === "/v2/document/doc1/result") {
        res.writeHead(200, { "content-type": "application/pdf" });
        return res.end("%PDF-1.4 übersetzt");
      }
      if (req.url === "/v2/translate") {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        requests.push(body);
        if (body.text.some((t: string) => t.includes("quota"))) return json(456, { message: "Quota exceeded" });
        // XML entities (&amp; …) stay as they are, like DeepL keeps them.
        const upper = (s: string) => s.replace(/&\w+;|[^&]+/g, (m) => (/^&\w+;$/.test(m) ? m : m.toUpperCase()));
        const translate = (t: string) =>
          `${body.target_lang}: ${t.replace(/(<x>.*?<\/x>)|([^<]+)/g, (_m: string, x?: string, plain?: string) => x ?? upper(plain!))}`;
        return json(200, {
          translations: body.text.map((t: string) => ({ detected_source_language: "EN", text: translate(t) })),
        });
      }
      json(404, { message: "not found" });
    });
  });
}

let server: Server;
let ctx: TestContext;
let pipeline: MediaPipeline;
let runner: CourseTranslationRunner;

beforeAll(async () => {
  server = fakeDeepL();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const deeplUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ctx = await createTestApp({ deeplUrl });
  pipeline = pipelineFor(ctx.services);
  const config = { ...loadConfig(), logLevel: "silent" as const, deeplUrl };
  runner = new CourseTranslationRunner({
    sql: ctx.services.sql,
    store: ctx.services.store,
    keyring: ctx.services.keyring,
    config,
    log: { info: () => {}, error: () => {} },
  });
}, 60_000);
afterAll(async () => {
  await ctx.close();
  server.close();
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

async function connected() {
  const owner = await signup(ctx.app);
  expect((await call(owner, "PUT", "/v1/admin/integrations/deepl", { apiKey: KEY })).json().integration).toMatchObject({
    connected: true,
    webhook: false,
  });
  return owner;
}

describe("DeepL translation", () => {
  it("checks the key and translates text on demand for trainers only", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    expect((await call(trainer, "POST", "/v1/translate/text", { text: "Hello", target: "DE" })).json().error).toBe(
      "not_connected",
    );
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/deepl", { apiKey: "dl-wrong-key-0000" })).json().error,
    ).toBe("integration_key_invalid");
    await call(owner, "PUT", "/v1/admin/integrations/deepl", { apiKey: KEY });

    expect((await call(learner, "POST", "/v1/translate/text", { text: "Hello", target: "DE" })).statusCode).toBe(403);
    const res = await call(trainer, "POST", "/v1/translate/text", {
      text: "Hello world",
      target: "DE",
      formality: "more",
    });
    expect(res.json()).toEqual({ text: "DE: HELLO WORLD", detectedSource: "EN" });
    expect(requests.at(-1)).toMatchObject({ target_lang: "DE", formality: "more" });

    expect((await call(trainer, "GET", "/v1/translate/languages")).json().target).toEqual([
      { code: "DE", name: "German", formality: true },
      { code: "EN-GB", name: "English (British)", formality: false },
    ]);
    expect((await call(trainer, "GET", "/v1/translate/usage")).json()).toEqual({ characters: 1200, limit: 500000 });
    expect((await call(trainer, "POST", "/v1/translate/text", { text: "over quota", target: "DE" })).json().error).toBe(
      "translation_quota",
    );
  });

  it("keeps Markdown code, inline code and links intact", async () => {
    const owner = await connected();
    const markdown =
      "# Pods\n\nRun `kubectl get pods` and read [the docs](https://k8s.io/docs).\n\n```bash\nkubectl apply -f pod.yaml\n```\n\nA & B < C";
    const res = await call(owner, "POST", "/v1/translate/text", { text: markdown, target: "DE", markdown: true });
    expect(requests.at(-1)!.tag_handling).toBe("xml");
    expect(res.json().text).toBe(
      "DE: # PODS\n\nDE: RUN `kubectl get pods` AND READ [THE DOCS](https://k8s.io/docs).\n\n```bash\nkubectl apply -f pod.yaml\n```\n\nDE: A & B < C",
    );
  });

  it("translates a quiz lesson into a copy, keeping answers, and caches what it translated", async () => {
    const owner = await connected();
    const { module } = await draftCourse(ctx.app, owner.token);
    const quiz = (
      await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "quiz",
        title: "Services quiz",
        content: {
          questions: [
            {
              id: "q1",
              prompt: "Which service is internal?",
              options: [
                { id: "a", text: "ClusterIP" },
                { id: "b", text: "NodePort" },
              ],
              correctOptionIds: ["a"],
              explanation: "Only inside.",
            },
          ],
        },
      })
    ).json().learningObject;

    const copy = await call(owner, "POST", `/v1/learning-objects/${quiz.id}/translate`, { target: "DE", mode: "copy" });
    expect(copy.statusCode).toBe(201);
    const lo = copy.json().learningObject;
    expect(lo).toMatchObject({ title: "DE: SERVICES QUIZ", position: quiz.position + 1 });
    expect(lo.content.questions[0]).toEqual({
      id: "q1",
      prompt: "DE: WHICH SERVICE IS INTERNAL?",
      options: [
        { id: "a", text: "DE: CLUSTERIP" },
        { id: "b", text: "DE: NODEPORT" },
      ],
      correctOptionIds: ["a"],
      explanation: "DE: ONLY INSIDE.",
    });

    const before = requests.length;
    const replaced = await call(owner, "POST", `/v1/learning-objects/${quiz.id}/translate`, {
      target: "DE",
      mode: "replace",
    });
    expect(replaced.json().learningObject.content.questions[0].prompt).toBe("DE: WHICH SERVICE IS INTERNAL?");
    expect(requests.length).toBe(before); // all from the cache
  });

  it("refuses lessons without text", async () => {
    const owner = await connected();
    const { lo } = await draftCourse(ctx.app, owner.token);
    expect(
      (await call(owner, "POST", `/v1/learning-objects/${lo.id}/translate`, { target: "DE", mode: "copy" })).json()
        .error,
    ).toBe("not_translatable");
  });
});

describe("subtitles and whole courses", () => {
  it("translates a video's subtitles, which learners get with the video", async () => {
    const owner = await connected();
    const { module } = await draftCourse(ctx.app, owner.token);
    const { video } = await uploadVideo(ctx.app, owner.token, module.id, { captions: FIXTURE_VTT });
    expect(
      (await call(owner, "POST", `/v1/videos/${video.id}/captions/translate`, { target: "DE" })).json().error,
    ).toBe("no_transcript");
    await drain(pipeline);

    const res = await call(owner, "POST", `/v1/videos/${video.id}/captions/translate`, { target: "de" });
    expect(res.statusCode).toBe(200);
    const detail = (await call(owner, "GET", `/v1/videos/${video.id}`)).json().video;
    expect(detail.captionTracks).toHaveLength(1);
    expect(detail.captionTracks[0].language).toBe("DE");
    expect(detail.captionTracks[0].segments[1]).toEqual({
      startMs: 3500,
      endMs: 6000,
      text: "de: EVERY POD GETS ITS OWN IP ADDRESS.",
    });

    expect((await call(owner, "DELETE", `/v1/videos/${video.id}/captions/de`)).statusCode).toBe(204);
    expect((await call(owner, "GET", `/v1/videos/${video.id}`)).json().video.captionTracks).toEqual([]);
  }, 120_000);

  it("gives a translated course copies of its lesson pictures, their descriptions translated (ADR 0562)", async () => {
    const owner = await connected();
    const { course, module } = await draftCourse(ctx.app, owner.token);
    const png = await sharp({ create: { width: 20, height: 10, channels: 3, background: "#123456" } })
      .png()
      .toBuffer();
    const up = await ctx.app.inject({
      method: "POST",
      url: `/v1/courses/${course.id}/lesson-pictures`,
      headers: { ...bearer(owner.token), "content-type": "image/png" },
      payload: png,
    });
    const original = up.json().picture as { url: string };
    await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
      type: "reading",
      title: "Sink",
      content: { body: `![A clean sink](${original.url})` },
    });
    await call(owner, "POST", `/v1/courses/${course.id}/translate`, { target: "DE", formality: "more" });
    expect(await runner.processNext()).toBe(true);
    const [job] = (await call(owner, "GET", `/v1/courses/${course.id}/translations`)).json().translations;
    const copy = (await call(owner, "GET", `/v1/courses/${job.targetCourseId}`)).json().course;
    const body = String(
      copy.modules[0].learningObjects.find((i: { type: string }) => i.type === "reading").content.body,
    );
    const [, alt, url] = /!\[([^\]]*)\]\(([^)]+)\)/.exec(body) ?? [];
    expect(alt).toBe("A CLEAN SINK");
    expect(url).toMatch(new RegExp(`^/v1/lesson-pictures/${owner.user.tenantId}/${job.targetCourseId}/`));
    expect((await call(owner, "GET", url!)).statusCode).toBe(200);
    const rows = await ctx.services.sql<{ source: string }[]>`
      select source from lesson_pictures where course_id = ${job.targetCourseId}`;
    expect(rows).toEqual([{ source: "copy" }]);
  });

  it("copies a whole course into another language as a new draft", async () => {
    const owner = await connected();
    const { course, module } = await draftCourse(ctx.app, owner.token);
    await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
      type: "reading",
      title: "Services",
      content: { body: "A Service gives pods a `stable` address." },
    });
    const { video } = await uploadVideo(ctx.app, owner.token, module.id, {
      captions: FIXTURE_VTT,
      title: "Pod networking",
    });
    await drain(pipeline);

    const started = await call(owner, "POST", `/v1/courses/${course.id}/translate`, {
      target: "DE",
      formality: "more",
    });
    expect(started.statusCode).toBe(201);
    expect(started.json().translation).toMatchObject({ status: "queued", target: "DE", targetCourseId: null });
    expect(await runner.processNext()).toBe(true);

    const [job] = (await call(owner, "GET", `/v1/courses/${course.id}/translations`)).json().translations;
    expect(job).toMatchObject({ status: "done", error: null, targetTitle: "DE: KUBERNETES NETWORKING" });
    const copy = (await call(owner, "GET", `/v1/courses/${job.targetCourseId}`)).json().course;
    expect(copy).toMatchObject({ title: "DE: KUBERNETES NETWORKING", summary: "DE: PODS TO INGRESS", status: "draft" });
    expect(copy.modules.map((m: { title: string }) => m.title)).toEqual(["DE: SERVICES"]);
    const items = copy.modules[0].learningObjects;
    expect(items.map((i: { title: string }) => i.title)).toEqual([
      "DE: CLUSTERIP VS NODEPORT",
      "DE: SERVICES",
      "DE: POD NETWORKING",
    ]);
    expect(items[1].content.body).toBe("DE: A SERVICE GIVES PODS A `stable` ADDRESS.");

    // The video is copied for the new course, with German subtitles.
    const copiedVideo = items[2].content.videoAssetId;
    expect(copiedVideo).toBeTruthy();
    expect(copiedVideo).not.toBe(video.id);
    await drain(pipeline);
    const detail = (await call(owner, "GET", `/v1/videos/${copiedVideo}`)).json().video;
    expect(detail).toMatchObject({ status: "ready" });
    expect(detail.captionTracks.map((c: { language: string }) => c.language)).toEqual(["DE"]);
    // The original course is untouched.
    expect((await call(owner, "GET", `/v1/courses/${course.id}`)).json().course.title).toBe("Kubernetes Networking");
  }, 180_000);
});

describe("documents", () => {
  it("translates a PDF with DeepL, keeps the result for download, and deletes it", async () => {
    const owner = await connected();
    const learner = await addUser(ctx.app, owner, "student");
    const upload = (filename: string, u: AuthResponse = owner) =>
      ctx.app.inject({
        method: "POST",
        url: `/v1/translate/documents?filename=${encodeURIComponent(filename)}&target=DE&formality=more`,
        headers: { ...bearer(u.token), "content-type": filename.endsWith(".pdf") ? "application/pdf" : "text/plain" },
        payload: Buffer.from("%PDF-1.4 original"),
      });
    expect((await upload("Handbuch.pdf", learner)).statusCode).toBe(403);
    expect((await upload("Handbuch.exe")).json().error).toBe("unsupported_document");

    const created = await upload("Handbuch.pdf");
    expect(created.statusCode).toBe(201);
    const doc = created.json().document;
    expect(doc).toMatchObject({ filename: "Handbuch (DE).pdf", status: "translating", target: "DE", sizeBytes: 17 });
    expect(documentUpload).toContain('name="target_lang"');
    expect(documentUpload).toContain("%PDF-1.4 original");
    const [stored] = await ctx.services.sql<
      { deeplKey: string }[]
    >`select deepl_key from translation_documents where id = ${doc.id}`;
    expect(stored!.deeplKey).not.toBe("doc-key-1");

    expect((await call(owner, "GET", `/v1/translate/documents/${doc.id}`)).json().document).toMatchObject({
      status: "translating",
      secondsRemaining: 5,
    });
    expect((await call(owner, "GET", `/v1/translate/documents/${doc.id}`)).json().document).toMatchObject({
      status: "done",
      billedCharacters: 42,
    });
    const file = await call(owner, "GET", `/v1/translate/documents/${doc.id}/file`);
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-type"]).toBe("application/pdf");
    expect(file.headers["content-disposition"]).toBe("attachment; filename*=UTF-8''Handbuch%20(DE).pdf");
    expect(file.body).toBe("%PDF-1.4 übersetzt");
    expect(
      (await call(owner, "GET", "/v1/translate/documents")).json().documents.map((d: { id: string }) => d.id),
    ).toContain(doc.id);

    expect((await call(owner, "DELETE", `/v1/translate/documents/${doc.id}`)).statusCode).toBe(204);
    expect((await call(owner, "GET", `/v1/translate/documents/${doc.id}`)).statusCode).toBe(404);
  });
});

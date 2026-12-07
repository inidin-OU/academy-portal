import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseFile } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { zip } from "../src/interop/zip.js";
import { inspectCredentials, markAiMedia, resetContentCredentials } from "../src/media/provenance.js";
import { checkStoredUpload } from "../src/media/uploads.js";
import { TEST_C2PA_CHAIN, TEST_C2PA_KEY } from "./fixtures/c2pa-test-ca.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

/**
 * Whoever uploads says whether a model made the file (ADR 0317): the `x-ai-generated` header on a
 * raw upload. The portal also reads the file: Content Credentials it comes with tell it where
 * nobody said so. What comes out stays with the file, and a file that can be signed is signed.
 */

function png(shade = 30): Buffer {
  const crc = (b: Buffer) => {
    let c = -1;
    for (const x of b) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ -1) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const l = Buffer.alloc(4);
    l.writeUInt32BE(data.length);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(t));
    return Buffer.concat([l, t, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(4, 0);
  ihdr.writeUInt32BE(4, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = Buffer.concat(
    Array.from({ length: 4 }, () => Buffer.from([0, ...Array(4).fill([shade, 58, 138]).flat()])),
  );
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const library = process.env.C2PA_LIBRARY_PATH;
const loads = (() => {
  try {
    if (!library || !existsSync(library)) return false;
    createRequire(import.meta.url)(library);
    return true;
  } catch {
    return false;
  }
})();

let ctx: TestContext;
beforeAll(async () => {
  resetContentCredentials();
  const base = loadConfig();
  // Where the library is at hand, the portal signs with the test certificate; else nothing is signed and the marks in the database are all there is.
  const dir = mkdtempSync(join(tmpdir(), "c2pa-upl-"));
  writeFileSync(join(dir, "chain.pem"), TEST_C2PA_CHAIN);
  writeFileSync(join(dir, "key.pem"), TEST_C2PA_KEY);
  writeFileSync(
    join(dir, "anchors.pem"),
    TEST_C2PA_CHAIN.slice(TEST_C2PA_CHAIN.indexOf("-----BEGIN CERTIFICATE-----", 10)),
  );
  ctx = await createTestApp({
    scorm: { contentUrl: "http://content.test" },
    ...(loads
      ? {
          contentCredentials: {
            ...base.contentCredentials,
            cert: join(dir, "chain.pem"),
            key: join(dir, "key.pem"),
            trustAnchors: join(dir, "anchors.pem"),
            mode: "test",
          },
        }
      : {}),
  } as Partial<ReturnType<typeof loadConfig>>);
}, 60_000);
afterAll(async () => {
  await ctx.close();
  resetContentCredentials();
});

const call = (user: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });
const send = (user: AuthResponse, method: "POST" | "PUT", url: string, body: Buffer, headers: Record<string, string>) =>
  ctx.app.inject({ method, url, headers: { ...bearer(user.token), ...headers }, payload: body });
const handout = (user: AuthResponse, courseId: string, name: string, body: Buffer, ai?: string) =>
  send(user, "POST", `/v1/courses/${courseId}/files`, body, {
    "content-type": "application/octet-stream",
    "x-file-name": encodeURIComponent(name),
    ...(ai ? { "x-ai-generated": ai } : {}),
  });

describe("uploads say whether a model made them", () => {
  it("keeps what the uploader says with a handout, and signs what can be signed", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const { course } = await draftCourse(ctx.app, trainer.token, "Pictures");

    const plain = (await handout(trainer, course.id, "photo.png", png())).json().file as CourseFile;
    expect(plain.aiGenerated).toBeUndefined();
    // Anything but a clear yes is a no.
    expect(
      ((await handout(trainer, course.id, "photo2.png", png(), "maybe")).json().file as CourseFile).aiGenerated,
    ).toBeUndefined();

    const said = (await handout(trainer, course.id, "generated.png", png(), "1")).json().file as CourseFile;
    expect(said.aiGenerated).toBe(true);
    // A kind of file nothing can sign keeps the mark all the same.
    const pdf = (
      await handout(trainer, course.id, "generated.pdf", Buffer.from("%PDF-1.4 made by a model"), "true")
    ).json().file as CourseFile;
    expect(pdf).toMatchObject({ aiGenerated: true, sizeBytes: 24 });

    const listed = (await call(trainer, "GET", `/v1/courses/${course.id}/files`)).json().files as CourseFile[];
    expect(
      listed
        .filter((f) => f.aiGenerated)
        .map((f) => f.name)
        .sort(),
    ).toEqual(["generated.pdf", "generated.png"]);

    const got = await ctx.app.inject({
      method: "GET",
      url: listed.find((f) => f.id === said.id)!.url,
      headers: bearer(trainer.token),
    });
    if (loads) {
      // The file now says so itself: the portal's signature, the upload as its parent.
      expect(got.rawPayload.equals(png())).toBe(false);
      expect(said.sizeBytes).toBe(got.rawPayload.length);
      expect(await inspectCredentials(ctx.config, got.rawPayload)).toMatchObject({ state: "trusted", ai: true });
    } else expect(got.rawPayload.equals(png())).toBe(true);
    // The file nobody called AI-made is as it was uploaded.
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: listed.find((f) => f.id === plain.id)!.url,
          headers: bearer(trainer.token),
        })
      ).rawPayload.equals(png()),
    ).toBe(true);
  });

  it.skipIf(!loads)(
    "learns from a file's own Content Credentials that it is AI-made, and leaves the file as it came",
    async () => {
      const owner = await signup(ctx.app);
      const { course } = await draftCourse(ctx.app, owner.token, "Signed elsewhere");
      const signedElsewhere = (await markAiMedia(ctx.config, png(90), { generator: "FLUX.2 [pro]", kind: "cover" }))
        .data;
      const file = (await handout(owner, course.id, "from-a-model.png", signedElsewhere)).json().file as CourseFile;
      expect(file.aiGenerated).toBe(true);
      expect(
        (await ctx.app.inject({ method: "GET", url: file.url, headers: bearer(owner.token) })).rawPayload.equals(
          signedElsewhere,
        ),
      ).toBe(true);
    },
  );

  it("marks a slide picture, a cover and a Studio video", async () => {
    const owner = await signup(ctx.app);
    const canvas = (await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Bilder" })).json()
      .presentation;
    const picture = (
      await send(owner, "POST", `/v1/presentations/${canvas.id}/images`, png(), {
        "content-type": "image/png",
        "x-ai-generated": "1",
      })
    ).json();
    expect(picture).toMatchObject({ ai: true });
    expect(
      (
        await send(owner, "POST", `/v1/presentations/${canvas.id}/images`, png(), { "content-type": "image/png" })
      ).json().ai,
    ).toBeUndefined();

    // The deck keeps the mark on the picture: saving without it puts it back.
    const item = { id: "p1", type: "image", image: picture.image, x: 0, y: 0, w: 100, h: 100, rotation: 0 };
    const deck = { items: [{ ...item, ai: true }], path: [] };
    const saved = (await call(owner, "PATCH", `/v1/presentations/${canvas.id}`, { deck })).json().presentation;
    expect(saved.deck.items[0].ai).toBe(true);
    const again = (
      await call(owner, "PATCH", `/v1/presentations/${canvas.id}`, { deck: { items: [item], path: [] } })
    ).json().presentation;
    expect(again.deck.items[0].ai).toBe(true);

    const { course } = await draftCourse(ctx.app, owner.token, "Cover");
    const covered = (
      await send(owner, "PUT", `/v1/courses/${course.id}/cover`, png(), {
        "content-type": "image/png",
        "x-ai-generated": "1",
      })
    ).json().course;
    expect(covered.coverCredit).toEqual({ source: "ai" });
    expect(
      (await send(owner, "PUT", `/v1/courses/${course.id}/cover`, png(), { "content-type": "image/png" })).json().course
        .coverCredit,
    ).toBeNull();

    // A presentation that is a PDF: said at the upload, kept with the presentation (ADR 0362).
    const pdfDeck = (await call(owner, "POST", "/v1/presentations", { kind: "pdf", title: "Handbuch" })).json()
      .presentation;
    const pdfBytes = Buffer.from("%PDF-1.4 not a real document, and nothing reads it here");
    const plainPdf = (
      await send(owner, "PUT", `/v1/presentations/${pdfDeck.id}/file`, pdfBytes, { "content-type": "application/pdf" })
    ).json().presentation;
    expect(plainPdf.aiGenerated).toBeUndefined();
    const aiPdf = (
      await send(owner, "PUT", `/v1/presentations/${pdfDeck.id}/file`, pdfBytes, {
        "content-type": "application/pdf",
        "x-ai-generated": "1",
      })
    ).json().presentation;
    expect(aiPdf).toMatchObject({ hasFile: true, aiGenerated: true });

    // A film from any AI tool: "other".
    const film = (
      await call(owner, "POST", "/v1/videos", {
        filename: "clip.mp4",
        contentType: "video/mp4",
        sizeBytes: 100,
        aiProvider: "other",
      })
    ).json().video;
    expect(film.aiProvider).toBe("other");
  });

  it("reads and signs a file past what memory takes where it lies (ADR 0320)", async () => {
    // Asked with a size past what is read into memory: the file is read and signed on the disk.
    const key = `test-uploads/${Date.now()}/big`;
    await ctx.services.store.put(key, png());
    const deps = { config: ctx.config, store: ctx.services.store };
    expect(await checkStoredUpload(deps, key, 200 * 1024 * 1024, false)).toEqual({
      ai: false,
      bytes: 200 * 1024 * 1024,
      sha256: null,
    });
    const said = await checkStoredUpload(deps, key, 200 * 1024 * 1024, true);
    expect(said.ai).toBe(true);
    if (loads) {
      // The signed copy took the file's place, with its own size and hash.
      const stored: Buffer[] = [];
      for await (const chunk of (await ctx.services.store.get(key))!) stored.push(chunk as Buffer);
      const signed = Buffer.concat(stored);
      expect(said).toEqual({
        ai: true,
        bytes: signed.length,
        sha256: createHash("sha256").update(signed).digest("hex"),
      });
      expect(await inspectCredentials(ctx.config, signed)).toMatchObject({ state: "trusted", ai: true });
      // Uploaded again as it is now: its own credentials say it, nothing is signed twice.
      expect(await checkStoredUpload(deps, key, 200 * 1024 * 1024, false)).toEqual({
        ai: true,
        bytes: 200 * 1024 * 1024,
        sha256: null,
      });
    } else expect(said.sha256).toBeNull();
    await ctx.services.store.deletePrefix(key);
  });

  it("marks the pictures of a whiteboard for good", async () => {
    const owner = await signup(ctx.app);
    const board = (await call(owner, "POST", "/v1/whiteboards", { title: "Skizze" })).json().whiteboard;
    const picture = (id: string, data: Buffer, extra: object = {}) => ({
      [id]: {
        id,
        mimeType: "image/png",
        dataURL: `data:image/png;base64,${data.toString("base64")}`,
        created: 1,
        ...extra,
      },
    });
    const save = (files: object, more: object = {}) =>
      call(owner, "PATCH", `/v1/whiteboards/${board.id}`, { scene: { elements: [], appState: {}, files }, ...more });
    const filesNow = async () =>
      (await call(owner, "GET", `/v1/whiteboards/${board.id}`)).json().whiteboard.scene.files as Record<
        string,
        { ai?: boolean }
      >;

    // A picture nobody says anything about, and a mark nobody but the portal may set.
    expect((await save(picture("a", png(), { ai: true }))).statusCode).toBe(200);
    expect((await filesNow()).a!.ai).toBeUndefined();
    // Said at the save that brings the picture: marked; the old picture isn't.
    await save({ ...picture("a", png()), ...picture("b", png(40)) }, { aiPictures: true });
    expect(await filesNow()).toMatchObject({ b: { ai: true } });
    expect((await filesNow()).a!.ai).toBeUndefined();
    // The editor knows nothing of the mark and sends the scene whole: it stays.
    await save({ ...picture("a", png()), ...picture("b", png(40)) });
    expect((await filesNow()).b!.ai).toBe(true);
    if (loads) {
      // A picture with Content Credentials that say so is marked without a word.
      const signedElsewhere = (
        await markAiMedia(ctx.config, png(120), { generator: "OpenAI GPT Image", kind: "slide" })
      ).data;
      await save({ ...picture("a", png()), ...picture("b", png(40)), ...picture("c", signedElsewhere) });
      expect((await filesNow()).c!.ai).toBe(true);
    }
  });

  it("marks a package its importer calls AI-made, and one whose media say so", async () => {
    const owner = await signup(ctx.app);
    const { course, module } = await draftCourse(ctx.app, owner.token, "Packages");
    const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="m1" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="org1"><organization identifier="org1"><title>Pack</title><item identifier="i1" identifierref="r1"><title>One</title></item></organization></organizations>
  <resources><resource identifier="r1" type="webcontent" adlcp:scormtype="sco" href="index.html"><file href="index.html"/></resource></resources>
</manifest>`;
    const item = async () =>
      (
        await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
          type: "scorm",
          title: "Pack",
          durationSeconds: 60,
          skillTags: [],
        })
      ).json().learningObject as { id: string };
    const bring = (id: string, files: { name: string; data: Buffer | string }[], ai?: string) =>
      send(
        owner,
        "POST",
        `/v1/learning-objects/${id}/scorm`,
        zip([{ name: "imsmanifest.xml", data: manifest }, { name: "index.html", data: "<p>x</p>" }, ...files]),
        { "content-type": "application/zip", ...(ai ? { "x-ai-generated": ai } : {}) },
      );
    const contentOf = async (id: string) =>
      (
        (await call(owner, "GET", `/v1/courses/${course.id}`)).json().course.modules[0].learningObjects as {
          id: string;
          content: { aiGenerated?: boolean };
        }[]
      ).find((lo) => lo.id === id)!.content;

    const plain = await item();
    expect((await bring(plain.id, [{ name: "media/p.png", data: png() }])).statusCode).toBe(201);
    expect((await contentOf(plain.id)).aiGenerated).toBeUndefined();
    const said = await item();
    expect((await bring(said.id, [], "1")).statusCode).toBe(201);
    expect((await contentOf(said.id)).aiGenerated).toBe(true);
    if (loads) {
      const told = await item();
      const signedElsewhere = (await markAiMedia(ctx.config, png(150), { generator: "FLUX.2 [pro]", kind: "cover" }))
        .data;
      expect((await bring(told.id, [{ name: "media/made.png", data: signedElsewhere }])).statusCode).toBe(201);
      expect((await contentOf(told.id)).aiGenerated).toBe(true);
    }
  });
});

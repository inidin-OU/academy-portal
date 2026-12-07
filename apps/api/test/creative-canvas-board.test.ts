import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CreativeBoardElement, CreativeSpace } from "@academy/contracts";
import {
  bearer,
  createTestApp,
  operatorSession,
  consoleStandIn,
  type ConsoleStandIn,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

/** The canvas prototype (ADR 0093): tool tiles in the board format, and pictures as files of the board. */
let ctx: TestContext, admin: ConsoleStandIn, author: AuthResponse, space: CreativeSpace;
const IP = "198.51.100.58";
const call = (
  u: AuthResponse,
  method: "GET" | "POST" | "PATCH" | "PUT",
  url: string,
  payload?: Record<string, unknown>,
) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(u.token),
    remoteAddress: IP,
    ...(payload === undefined ? {} : { payload }),
  });
const base = () => "/v1/creative/spaces/" + space.id;
const element = (id: string, extra: Record<string, unknown> = {}): CreativeBoardElement => ({
  id,
  type: "rectangle",
  version: 1,
  versionNonce: 100,
  isDeleted: false,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  ...extra,
});
const png = () => {
  const b = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(b);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(4, 16);
  b.writeUInt32BE(4, 20);
  return b;
};
async function board() {
  const r = await call(author, "POST", base() + "/artifacts", { kind: "whiteboard", title: "Canvas" });
  expect(r.statusCode, r.body).toBe(201);
  return { id: r.json().artifact.id as string, url: base() + "/artifacts/" + r.json().artifact.id };
}
async function upload(url: string) {
  const revision = (await call(author, "GET", url)).json().artifact.revision,
    bytes = png();
  const r = await ctx.app.inject({
    method: "POST",
    url: url + "/assets",
    remoteAddress: IP,
    payload: bytes,
    headers: {
      ...bearer(author.token),
      "content-type": "application/octet-stream",
      "x-file-name": "picture.png",
      "x-file-size": String(bytes.length),
      "x-file-type": "image/png",
      "x-creative-revision": String(revision),
    },
  });
  expect(r.statusCode, r.body).toBe(201);
  return (r.json().assets as { id: string; filename: string }[]).find((a) => a.filename === "picture.png")!.id;
}
beforeAll(async () => {
  ctx = await createTestApp();
  admin = consoleStandIn(ctx);
  author = await operatorSession(ctx, uniqueSlug("canvasboard") + "@creative.test", IP);
  await admin.creative(true);
  space = (
    await call(author, "POST", "/v1/creative/spaces", {
      scope: "platform",
      kind: "personal",
      title: "Canvas prototype",
    })
  ).json().space;
}, 120000);
afterAll(async () => {
  if (ctx && admin) await admin.creative(false);
  await ctx?.close();
});

describe("canvas prototype", () => {
  it("keeps tool tiles with their content and refuses other links", async () => {
    const b = await board();
    const table = element("table", {
      type: "embeddable",
      link: "https://tool.academy.invalid/table",
      customData: { rows: [["a", "b"]] },
    });
    const r = await call(author, "POST", b.url + "/board", { elements: [table], files: {} });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().scene.elements[0]).toMatchObject({
      type: "embeddable",
      link: "https://tool.academy.invalid/table",
      customData: { rows: [["a", "b"]] },
    });
    for (const bad of [
      element("outside", { type: "embeddable", link: "https://example.com/" }),
      element("textlink", { link: "https://tool.academy.invalid/table" }),
    ])
      expect((await call(author, "POST", b.url + "/board", { elements: [bad], files: {} })).statusCode).toBe(400);
  });
  it("refers to pictures that are files of the same board only", async () => {
    const b = await board(),
      other = await board();
    const asset = await upload(b.url),
      foreign = await upload(other.url);
    const image = element("pic", { type: "image", fileId: "f1" });
    const ok = await call(author, "POST", b.url + "/board", {
      elements: [image],
      files: { f1: { id: "f1", mimeType: "image/png", assetId: asset, created: 1 } },
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().scene.files.f1).toMatchObject({ assetId: asset });
    const wrong = await call(author, "POST", b.url + "/board", {
      elements: [element("pic2", { type: "image", fileId: "f2" })],
      files: { f2: { id: "f2", mimeType: "image/png", assetId: foreign, created: 1 } },
    });
    expect(wrong.statusCode).toBe(400);
    const changed = await call(author, "POST", b.url + "/board", {
      elements: [],
      files: { f1: { id: "f1", mimeType: "image/png", assetId: foreign, created: 1 } },
    });
    expect(changed.statusCode).toBe(409);
  });
});

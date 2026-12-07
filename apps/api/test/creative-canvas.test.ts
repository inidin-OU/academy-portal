import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import * as Y from "yjs";
import type { AuthResponse, CreativeSpace } from "@academy/contracts";
import {
  bearer,
  createTestApp,
  operatorSession,
  consoleStandIn,
  type ConsoleStandIn,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

/** A document with a canvas (ADR 0088): rich blocks written together, embeds, and versions that keep the embedded work. */
let ctx: TestContext, admin: ConsoleStandIn, author: AuthResponse, space: CreativeSpace;
const IP = "198.51.100.57";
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
const encode = (doc: Y.Doc) => Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
const push = (id: string, doc: Y.Doc) =>
  call(author, "POST", base() + "/artifacts/" + id + "/text/updates", { requestId: randomUUID(), update: encode(doc) });
async function canvas(title: string) {
  const r = await call(author, "POST", base() + "/artifacts", { title, kind: "canvas" });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().artifact.id as string;
}
beforeAll(async () => {
  ctx = await createTestApp();
  admin = consoleStandIn(ctx);
  author = await operatorSession(ctx, uniqueSlug("canvas") + "@creative.test", IP);
  await admin.creative(true);
  const r = await call(author, "POST", "/v1/creative/spaces", {
    scope: "platform",
    kind: "personal",
    title: "Canvas studio",
  });
  expect(r.statusCode, r.body).toBe(201);
  space = r.json().space;
}, 120000);
afterAll(async () => {
  if (ctx && admin) await admin.creative(false);
  await ctx?.close();
});

describe("document with a canvas", () => {
  it("starts empty, takes rich blocks written together and keeps them as checked JSON", async () => {
    const id = await canvas("Campaign");
    expect((await call(author, "GET", base() + "/artifacts/" + id)).json().content).toEqual({
      doc: { type: "doc", content: [] },
      text: "",
    });
    const doc = new Y.Doc(),
      fragment = doc.getXmlFragment("doc");
    const heading = new Y.XmlElement("heading"),
      paragraph = new Y.XmlElement("paragraph");
    fragment.insert(0, [heading, paragraph]);
    heading.setAttribute("level", 2 as unknown as string);
    const h = new Y.XmlText(),
      p = new Y.XmlText();
    heading.insert(0, [h]);
    paragraph.insert(0, [p]);
    h.insert(0, "Idea");
    p.insert(0, "Bold start", { bold: {} });
    const r = await push(id, doc);
    expect(r.statusCode, r.body).toBe(200);
    const content = (await call(author, "GET", base() + "/artifacts/" + id)).json().content;
    expect(content.doc.content[0]).toEqual({
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: "Idea" }],
    });
    expect(content.doc.content[1].content[0]).toEqual({ type: "text", text: "Bold start", marks: [{ type: "bold" }] });
    expect(content.text).toContain("Bold start");
  });
  it("refuses blocks, marks and links it does not know", async () => {
    const id = await canvas("Refusals");
    const script = new Y.Doc();
    script.getXmlFragment("doc").insert(0, [new Y.XmlElement("script")]);
    const r1 = await push(id, script);
    expect(r1.statusCode).toBe(400);
    expect(r1.json().error).toBe("creative_invalid_update");
    const link = new Y.Doc(),
      para = new Y.XmlElement("paragraph"),
      text = new Y.XmlText();
    link.getXmlFragment("doc").insert(0, [para]);
    para.insert(0, [text]);
    text.insert(0, "click", { link: { href: "javascript:alert(1)" } });
    expect((await push(id, link)).statusCode).toBe(400);
    const plain = new Y.Doc();
    plain.getText("text").insert(0, "not a canvas");
    expect((await push(id, plain)).statusCode).toBe(400);
  });
  it("embeds a board and saves its version together with the document's", async () => {
    const board = await call(author, "POST", base() + "/artifacts", { title: "Sketch", kind: "whiteboard" });
    const boardId = board.json().artifact.id as string;
    const id = await canvas("With board");
    const doc = new Y.Doc(),
      embed = new Y.XmlElement("creativeEmbed");
    doc.getXmlFragment("doc").insert(0, [embed]);
    embed.setAttribute("artifactId", boardId);
    embed.setAttribute("kind", "whiteboard");
    expect((await push(id, doc)).statusCode).toBe(200);
    const bad = new Y.Doc(),
      wrong = new Y.XmlElement("creativeEmbed");
    bad.getXmlFragment("doc").insert(0, [wrong]);
    wrong.setAttribute("artifactId", "not-an-id");
    wrong.setAttribute("kind", "whiteboard");
    expect((await push(await canvas("Bad embed"), bad)).statusCode).toBe(400);
    const a = (await call(author, "GET", base() + "/artifacts/" + id)).json().artifact;
    const v = await call(author, "POST", base() + "/artifacts/" + id + "/versions", { revision: a.revision });
    expect(v.statusCode, v.body).toBe(201);
    const version = (
      await call(author, "GET", base() + "/artifacts/" + id + "/versions/" + v.json().version.id)
    ).json();
    expect(version.embeds).toHaveLength(1);
    expect(version.embeds[0].artifactId).toBe(boardId);
    const boardVersions = (await call(author, "GET", base() + "/artifacts/" + boardId + "/versions")).json().versions;
    expect(boardVersions.map((x: { id: string }) => x.id)).toContain(version.embeds[0].embedVersionId);
  });
});

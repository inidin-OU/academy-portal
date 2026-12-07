import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CREATIVE_MERMAID_RENDERER, type AuthResponse, type CreativeSpace } from "@academy/contracts";
import {
  bearer,
  createTestApp,
  operatorSession,
  consoleStandIn,
  type ConsoleStandIn,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";
let a: TestContext, admin: ConsoleStandIn, author: AuthResponse, peer: AuthResponse, space: CreativeSpace;
const IP = "198.51.100.47";
const call = (
  u: AuthResponse,
  method: "GET" | "POST" | "PATCH" | "PUT",
  url: string,
  payload?: Record<string, unknown>,
) => a.app.inject({ method, url, headers: bearer(u.token), ...(payload === undefined ? {} : { payload }) });
const base = () => "/v1/creative/spaces/" + space.id;
beforeAll(async () => {
  a = await createTestApp();
  admin = consoleStandIn(a);
  author = await operatorSession(a, uniqueSlug("mermaid") + "@creative.test", IP);
  peer = await operatorSession(a, uniqueSlug("mermaid") + "@creative.test", IP);
  await admin.creative(true);
  space = (
    await call(author, "POST", "/v1/creative/spaces", { scope: "platform", kind: "group", title: "Diagrams" })
  ).json().space;
  await call(author, "POST", base() + "/members", { email: peer.user.email, role: "student" });
  await call(peer, "POST", base() + "/accept");
}, 120000);
afterAll(async () => {
  if (a && admin) await admin.creative(false);
  await a?.close();
});
describe("Creative Mermaid diagrams", () => {
  it("stores bounded diagram source privately and freezes it in versions", async () => {
    const created = await call(author, "POST", base() + "/artifacts", { kind: "mermaid", title: "Flow" });
    expect(created.statusCode, created.body).toBe(201);
    const d = created.json(),
      url = base() + "/artifacts/" + d.artifact.id;
    expect(d.artifact.kind).toBe("mermaid");
    expect(d.content).toEqual({ format: 1, source: "", renderer: CREATIVE_MERMAID_RENDERER });
    expect((await call(peer, "GET", url)).statusCode).toBe(404);
    const source = "flowchart TD\n  A[Start] --> B[Done]";
    const saved = await call(author, "PATCH", url, {
      revision: d.artifact.revision,
      content: { format: 1, source, renderer: CREATIVE_MERMAID_RENDERER },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const revision = saved.json().artifact.revision;
    for (const content of [
      { format: 1, source: "x".repeat(50_001), renderer: CREATIVE_MERMAID_RENDERER },
      { format: 1, source, renderer: "latest" },
      { format: 2, source, renderer: CREATIVE_MERMAID_RENDERER },
      { format: 1, source, renderer: CREATIVE_MERMAID_RENDERER, html: "<script>" },
      { text: source },
    ])
      expect((await call(author, "PATCH", url, { revision, content })).statusCode).toBe(400);
    const version = (await call(author, "POST", url + "/versions", { revision })).json().version;
    await call(author, "PATCH", url, {
      revision,
      content: { format: 1, source: "flowchart LR\n  X --> Y", renderer: CREATIVE_MERMAID_RENDERER },
    });
    const fixed = (await call(author, "GET", url + "/versions/" + version.id)).json();
    expect(fixed.content.source).toBe(source);
    expect(fixed.version.kind).toBe("mermaid");
  });
});

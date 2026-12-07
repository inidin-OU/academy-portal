import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TOOLS } from "../src/modules/mcp/tools.js";
import { scopeOfTool } from "../src/modules/mcp/scopes.js";
import { z } from "zod";
import {
  STABLE_ROUTES,
  STABLE_TOOLS,
  breaks,
  inputShape,
  mergeShape,
  outputShape,
  type StableToolContract,
} from "../src/modules/mcp/stable.js";
import { scopeOfRequest } from "../src/modules/mcp/scopes.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

/**
 * The stable tools keep their contract (ADR 0347): docs/integrations/mcp-stable-v1.json. Each is
 * called as a learner with a filled course; what it takes and what it answers may only grow.
 * UPDATE_MCP_CONTRACT=1 adds to the file (new tools, new fields) and never removes from it.
 */

const FILE = fileURLToPath(new URL("../../../docs/integrations/mcp-stable-v1.json", import.meta.url));
interface ContractFile {
  version: 1;
  promise: string;
  tools: Record<string, StableToolContract>;
  routes?: Record<string, StableToolContract>;
}

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

/** A learner with a published course, progress and a note: the stable tools have something to show. */
async function fixture() {
  const owner = await signup(ctx.app);
  const student = await addUser(ctx.app, owner, "student");
  const { course, module } = await draftCourse(ctx.app, owner.token, "Stable course");
  const reading = (
    await ctx.app.inject({
      method: "POST",
      url: `/v1/modules/${module.id}/learning-objects`,
      headers: bearer(owner.token),
      payload: { type: "reading", title: "Read me", content: { body: "Services route traffic." } },
    })
  ).json().learningObject as { id: string };
  expect(
    (await ctx.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) }))
      .statusCode,
  ).toBe(200);
  // A message from the organisation, so the list of conversations has one to show.
  const sent = await ctx.app.inject({
    method: "POST",
    url: "/v1/inbox",
    headers: bearer(owner.token),
    payload: { recipientIds: [student.user.id], subject: "Welcome", body: "Good luck with the course." },
  });
  expect(sent.statusCode, sent.body).toBe(201);
  // A live session ahead, to register for and cancel.
  const trainer = await addUser(ctx.app, owner, "trainer");
  const live = await ctx.app.inject({
    method: "POST",
    url: "/v1/live-sessions",
    headers: bearer(trainer.token),
    payload: {
      title: "Q&A",
      description: "Questions about services",
      scheduledStart: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    },
  });
  expect(live.statusCode, live.body).toBe(201);
  const token = (
    await ctx.app.inject({
      method: "POST",
      url: "/v1/me/tokens",
      headers: bearer(student.token),
      payload: { name: "Contract" },
    })
  ).json().secret as string;
  return {
    session: student.token,
    token,
    courseId: course.id as string,
    lessonId: reading.id,
    conversationId: sent.json().id as string,
    liveSessionId: live.json().session.id as string,
  };
}

/** Arguments for each stable tool; a new stable tool needs its line here. */
const ARGS: Record<string, (f: Awaited<ReturnType<typeof fixture>>) => Record<string, unknown>> = {
  whoami: () => ({}),
  my_session: () => ({}),
  my_courses: () => ({}),
  get_course: (f) => ({ courseId: f.courseId }),
  my_course_progress: (f) => ({ courseId: f.courseId }),
  get_course_package: (f) => ({ courseId: f.courseId }),
  update_lesson_progress: (f) => ({ id: f.lessonId, completed: true }),
  add_note: (f) => ({ learningObjectId: f.lessonId, text: "Remember ClusterIP" }),
  my_notes: () => ({}),
  my_calendar: () => ({}),
  list_messages: () => ({}),
  my_plan: () => ({}),
  read_conversation: (f) => ({ conversationId: f.conversationId }),
  reply_in_conversation: (f) => ({
    conversationId: f.conversationId,
    body: "Thank you!",
    idempotencyKey: "contract-reply-0001",
  }),
  unread_messages_count: () => ({}),
  register_for_live_session: (f) => ({ id: f.liveSessionId }),
  unregister_from_live_session: (f) => ({ id: f.liveSessionId }),
};

describe("stable tools (v1)", () => {
  it("keep every name, route, scope, input field and output field they promised", async () => {
    const f = await fixture();
    const now: Record<string, StableToolContract> = {};
    for (const name of STABLE_TOOLS) {
      const tool = TOOLS.get(name);
      expect(tool, `stable tool ${name} must exist`).toBeTruthy();
      const args = ARGS[name];
      expect(args, `stable tool ${name} needs arguments in ARGS`).toBeTruthy();
      const res = await ctx.app.inject({
        method: "POST",
        url: "/v1/mcp",
        headers: bearer(f.token),
        payload: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args!(f) } },
      });
      const result = res.json().result;
      expect(result?.isError, `${name}: ${JSON.stringify(result?.content)}`).toBeUndefined();
      now[name] = {
        method: tool!.method,
        path: tool!.path,
        scope: scopeOfTool(tool!),
        input: inputShape(tool!),
        output: outputShape(result.structuredContent ?? {}),
      };
    }

    // The REST routes the app calls directly: what they take, and what reading ones answer (as the learner, in the portal's session).
    const routesNow: Record<string, StableToolContract> = {};
    for (const r of STABLE_ROUTES) {
      expect(scopeOfRequest(r.method, r.path), `${r.method} ${r.path}`).toBe(r.scope);
      let output: Record<string, string[]> = {};
      if (r.method === "GET") {
        const res = await ctx.app.inject({ method: "GET", url: r.path, headers: bearer(f.session) });
        expect(res.statusCode, `${r.path}: ${res.body}`).toBe(200);
        output = outputShape(res.json());
      }
      routesNow[`${r.method} ${r.path}`] = {
        method: r.method,
        path: r.path,
        scope: r.scope,
        input: inputShape({ input: r.input ?? z.object({}) }),
        output,
      };
    }

    const was: ContractFile = existsSync(FILE)
      ? JSON.parse(readFileSync(FILE, "utf8"))
      : { version: 1, promise: "", tools: {} };
    // A tool once stable stays stable.
    for (const name of Object.keys(was.tools)) expect(STABLE_TOOLS, `${name} is in the contract`).toContain(name);
    for (const key of Object.keys(was.routes ?? {}))
      expect(Object.keys(routesNow), `${key} is in the contract`).toContain(key);
    const broken = [
      ...Object.entries(was.tools).flatMap(([name, c]) => breaks(name, c, now[name]!)),
      ...Object.entries(was.routes ?? {}).flatMap(([key, c]) => breaks(key, c, routesNow[key]!)),
    ];
    expect(broken).toEqual([]);

    const merged: ContractFile = {
      version: 1,
      promise:
        "Only ever added to: tools, fields of their input and output, scopes and routes stay; a breaking change comes as a new tool beside the old one, announced 12 months ahead (ADR 0347).",
      tools: Object.fromEntries(
        STABLE_TOOLS.map((name) => {
          const old = was.tools[name];
          const cur = now[name]!;
          return [
            name,
            old
              ? {
                  ...cur,
                  input: {
                    properties: { ...old.input.properties, ...cur.input.properties },
                    required: cur.input.required,
                  },
                  output: mergeShape(old.output, cur.output),
                }
              : cur,
          ];
        }),
      ),
      routes: Object.fromEntries(
        Object.entries(routesNow).map(([key, cur]) => {
          const old = was.routes?.[key];
          return [
            key,
            old
              ? {
                  ...cur,
                  input: {
                    properties: { ...old.input.properties, ...cur.input.properties },
                    required: cur.input.required,
                  },
                  output: mergeShape(old.output, cur.output),
                }
              : cur,
          ];
        }),
      ),
    };
    const text = `${JSON.stringify(merged, null, 2)}\n`;
    if (process.env.UPDATE_MCP_CONTRACT === "1") writeFileSync(FILE, text);
    else {
      expect(Object.keys(was.tools).sort(), "a new stable tool: run with UPDATE_MCP_CONTRACT=1").toEqual(
        [...STABLE_TOOLS].sort(),
      );
      expect(Object.keys(was.routes ?? {}).sort(), "a new stable route: run with UPDATE_MCP_CONTRACT=1").toEqual(
        Object.keys(routesNow).sort(),
      );
    }
  });

  it("are marked stable in the tool list", async () => {
    const f = await fixture();
    const tools = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/mcp",
        headers: bearer(f.token),
        payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
      })
    ).json().result.tools as {
      name: string;
      _meta?: Record<string, string>;
    }[];
    expect(tools.find((t) => t.name === "my_courses")?._meta).toEqual({ "academy/stable": "v1" });
    expect(tools.find((t) => t.name === "add_note")?._meta).toEqual({ "academy/stable": "v1" });
    expect(tools.find((t) => t.name === "edit_note")?._meta).toBeUndefined();
  });
});

describe("the compatibility rules", () => {
  const base: StableToolContract = {
    method: "GET",
    path: "/v1/x",
    scope: "learn:read",
    input: { properties: { a: ["string"], b: ["number"] }, required: ["a"] },
    output: {
      $: ["object"],
      "$.items": ["array"],
      "$.items[]": ["object"],
      "$.items[].title": ["string"],
      "$.note": ["null", "string"],
    },
  };
  it("lets additions through", () => {
    const grown = {
      ...base,
      input: { properties: { ...base.input.properties, c: ["boolean"] }, required: ["a"] },
      output: { ...base.output, "$.extra": ["number"] },
    };
    expect(breaks("x", base, grown)).toEqual([]);
    // An empty list or a null this time leaves nothing to compare below it.
    expect(breaks("x", base, { ...base, output: { $: ["object"], "$.items": ["array"], "$.note": ["null"] } })).toEqual(
      [],
    );
  });
  it("finds removals, type changes, new required fields and moved routes", () => {
    const changed: StableToolContract = {
      method: "POST",
      path: "/v1/y",
      scope: "learn:write",
      input: { properties: { a: ["number"] }, required: ["a", "d"] },
      output: { $: ["object"], "$.items": ["array"], "$.items[]": ["object"], "$.items[].title": ["number"] },
    };
    const found = breaks("x", base, changed);
    expect(found).toEqual(
      expect.arrayContaining([
        expect.stringContaining("route"),
        expect.stringContaining("scope"),
        expect.stringContaining("input field a no longer takes"),
        expect.stringContaining("input field b was removed"),
        expect.stringContaining("input field d became required"),
        expect.stringContaining("$.items[].title was string"),
        expect.stringContaining("$.note is gone"),
      ]),
    );
  });
});

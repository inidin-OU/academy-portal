import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, OPERATOR_PASSWORD, signup, type TestContext } from "./helpers.js";
import type { Claims } from "../src/auth/plugin.js";
import { kitTools } from "../src/modules/mcp/tools-kits.js";
import { exclusionOf, routeKey } from "../src/modules/mcp/coverage.js";
import { REVISION_PATTERN } from "../src/kits/revision.js";

/**
 * Trainers build the organisation's topic kits through MCP (ADR 0530 part 3): every change names the
 * revision it was read at and lands once, a version an agent writes names its author, composing
 * starts no translation, and agents create only so many topics and versions a day. A person signed in
 * works as before.
 */

let ctx: TestContext;
let org: AuthResponse & { slug: string };
let trainer: AuthResponse;
let secret = "";
const key = `mcp-kit-edit-${randomBytes(3).toString("hex")}`;
const writer = { provider: "anthropic", model: "claude" };
const body = { objectives: ["Einen Lauf starten"], explanation: "So starten Sie einen Lauf." };

beforeAll(async () => {
  ctx = await createTestApp();
  org = await signup(ctx.app);
  trainer = await addUser(ctx.app, org, "trainer");
  secret = await tokenFor(trainer);
}, 60_000);
afterAll(async () => {
  const sql = ctx.services.sql;
  await sql`delete from platform_settings where key = 'agentKitLimits'`;
  const ids = (await sql<{ id: string }[]>`select id from kit_topics where key like ${`${key}%`}`).map((t) => t.id);
  for (const table of ["kit_projects", "kit_modules", "kit_blocks", "kit_jobs"])
    await sql`delete from ${sql(table)} where topic_id = any(${ids}::uuid[])`;
  await sql`delete from kit_topics where id = any(${ids}::uuid[])`;
  await ctx.close();
});

const rest = (
  token: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
  revision?: string,
) =>
  ctx.app.inject({
    method,
    url,
    headers: { ...bearer(token), ...(revision ? { "if-match": revision } : {}) },
    ...(payload ? { payload } : {}),
  });

async function tokenFor(session: AuthResponse, extra: object = {}) {
  const make = (more: object) =>
    ctx.app.inject({
      method: "POST",
      url: "/v1/me/tokens",
      headers: bearer(session.token),
      payload: { name: "Claude", ...extra, ...more },
    });
  let res = await make({});
  if (res.json().error === "wrong_password") res = await make({ password: OPERATOR_PASSWORD });
  expect(res.statusCode, res.body).toBe(201);
  return (res.json() as { secret: string }).secret;
}

let rpcId = 0;
const rpc = (token: string, method: string, params?: object) =>
  ctx.app.inject({
    method: "POST",
    url: "/v1/mcp",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    payload: { jsonrpc: "2.0", id: ++rpcId, method, ...(params ? { params } : {}) },
  });
type Result = {
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};
const call = async (token: string, name: string, args: object = {}) => {
  const res = await rpc(token, "tools/call", { name, arguments: args });
  expect(res.statusCode).toBe(200);
  return res.json().result as Result;
};
/** A tool that worked: its answer. */
const ok = async (name: string, args: object) => {
  const res = await call(secret, name, args);
  expect(res.isError, `${name}: ${res.content[0]?.text}`).toBeUndefined();
  return res.structuredContent!;
};
/** What a tool that was refused says (it carries the route's error code). */
const refused = async (name: string, args: object, token = secret) => {
  const res = await call(token, name, args);
  expect(res.isError, name).toBe(true);
  return res.content[0]!.text;
};
const toolNames = async (token: string) =>
  ((await rpc(token, "tools/list")).json().result.tools as { name: string }[]).map((t) => t.name);
/** A request made for an agent without MCP: the person's session as an access token signs it. */
const asAgent = (session: AuthResponse) => {
  const { iat: _iat, exp: _exp, sid: _sid, ...person } = ctx.app.jwt.decode<Record<string, unknown>>(session.token)!;
  return ctx.app.jwt.sign({ ...person, via: "access_token" } as Claims, { expiresIn: "5m" });
};

const building = [
  "create_topic_kit",
  "update_topic_kit",
  "archive_topic_kit",
  "save_topic_kit_competencies",
  "save_topic_kit_block",
  "create_topic_kit_version",
  "update_topic_kit_version",
  "delete_topic_kit_version",
  "save_topic_kit_module",
  "delete_topic_kit_module",
  "save_topic_kit_project",
  "approve_topic_kit_project",
  "compose_topic_kit_course",
  "course_from_topic_kit",
];

describe("building a topic kit through MCP (ADR 0530 part 3)", () => {
  it("has a tool for every building route; deleting a topic stays in the course studio", async () => {
    for (const name of building) {
      const tool = kitTools.find((t) => t.name === name)!;
      expect(tool, name).toBeDefined();
      expect(exclusionOf(routeKey(tool.method, tool.path)), name).toBeUndefined();
      // Every change but a new topic names the revision it read; deciding and deleting ask for the person's word.
      if (name !== "create_topic_kit") expect(tool.input.shape, name).toHaveProperty("revision");
      if (tool.dangerous) expect(tool.input.shape, name).toHaveProperty("confirm");
    }
    for (const name of ["approve_topic_kit_project", "delete_topic_kit_version", "course_from_topic_kit"])
      expect(kitTools.find((t) => t.name === name)!.dangerous, name).toBe(true);
    // Composing takes no translation and no cap: nothing here starts a run.
    const compose = kitTools.find((t) => t.name === "compose_topic_kit_course")!.input.shape;
    expect(compose).not.toHaveProperty("translate");
    expect(compose).not.toHaveProperty("costCap");
    expect(exclusionOf(routeKey("DELETE", "/v1/admin/kits/{id}"))?.reason).toContain("archive_topic_kit");

    expect(await toolNames(secret)).toEqual(expect.arrayContaining(building));
    const readOnly = await toolNames(await tokenFor(trainer, { readOnly: true }));
    expect(readOnly).toContain("get_topic_kit");
    for (const name of building) expect(readOnly).not.toContain(name);
    const learner = await addUser(ctx.app, org, "student");
    expect(await toolNames(await tokenFor(learner))).not.toContain("create_topic_kit");
  });

  it("builds a kit step by step, each change on the revision of the last answer, and the log names the agent", async () => {
    const made = await ok("create_topic_kit", { key, title: "Batch-Läufe", language: "de" });
    const topic = made.topic as { id: string; revision: string };
    expect(topic.revision).toMatch(REVISION_PATTERN);
    let revision = topic.revision;
    const next = (answer: Record<string, unknown>) => {
      expect(answer.topicRevision).toMatch(REVISION_PATTERN);
      expect(answer.topicRevision).not.toBe(revision);
      revision = answer.topicRevision as string;
    };

    next(
      await ok("save_topic_kit_competencies", {
        id: topic.id,
        revision,
        competencies: [
          { key: "batch", title: "Batch", observable: "startet einen Lauf", level: "beginner", evidence: "ein Lauf" },
        ],
      }),
    );
    next(
      await ok("save_topic_kit_block", {
        id: topic.id,
        key: "batch",
        revision,
        title: "Batch",
        competencies: [{ key: "batch" }],
      }),
    );
    const created = await ok("create_topic_kit_version", {
      id: topic.id,
      key: "batch",
      revision,
      author: writer,
      body,
    });
    next(created);
    const version = created.version as { id: string; revision: string; status: string; author: unknown };
    expect(version).toMatchObject({ status: "draft", author: writer });

    const changed = await ok("update_topic_kit_version", {
      id: version.id,
      revision: version.revision,
      author: writer,
      body: { ...body, explanation: "So starten Sie einen Lauf, Schritt für Schritt." },
    });
    expect((changed.version as { revision: string }).revision).not.toBe(version.revision);

    next(
      await ok("save_topic_kit_module", {
        id: topic.id,
        key: "start",
        revision,
        title: "Start",
        goal: "Einen Lauf starten",
        blocks: ["batch"],
        finalTask: { title: "Ein Lauf", task: "Starten Sie einen Lauf." },
      }),
    );
    next(await ok("update_topic_kit", { id: topic.id, revision, description: "Läufe im Batch" }));
    next(await ok("delete_topic_kit_module", { id: topic.id, key: "start", revision, confirm: true }));
    next(await ok("archive_topic_kit", { id: topic.id, revision, archived: true, confirm: true }));
    next(await ok("archive_topic_kit", { id: topic.id, revision, archived: false, confirm: true }));

    const entries = await ctx.services.sql<{ action: string; details: Record<string, unknown> }[]>`
      select action, details from audit_log where tenant_id = ${org.user.tenantId} and action like 'kit.%'
        and (details->>'target' = ${`kit_topic:${topic.id}`} or details->>'target' = ${`kit_version:${version.id}`})
      order by seq`;
    expect(entries.map((e) => e.action)).toEqual([
      "kit.topic_created",
      "kit.competencies_saved",
      "kit.block_saved",
      "kit.version_created",
      "kit.version_changed",
      "kit.module_saved",
      "kit.topic_changed",
      "kit.module_deleted",
      "kit.topic_archived",
      "kit.topic_restored",
    ]);
    for (const e of entries) expect(e.details).toMatchObject({ via: "agent" });
  });

  it("saves a project template, approves it only on the person's word, composes a course from it", async () => {
    const topic = (await ok("create_topic_kit", { key: `${key}-project`, title: "Projekt" })).topic as {
      id: string;
      revision: string;
    };
    let revision = (
      await ok("save_topic_kit_competencies", {
        id: topic.id,
        revision: topic.revision,
        competencies: [{ key: "lauf", title: "Lauf", observable: "startet", level: "beginner", evidence: "ein Lauf" }],
      })
    ).topicRevision as string;
    const project = {
      id: topic.id,
      key: "app",
      title: "Eine kleine App",
      summary: "Eine App, die einen Lauf startet.",
      spec: "Die App startet einen Lauf und meldet das Ergebnis.",
      milestones: [
        {
          key: "start",
          title: "Start",
          goal: "Ein Lauf startet",
          competencies: ["lauf"],
          tests: [{ key: "laeuft", title: "Es läuft", expect: { contains: ["ok"] } }],
        },
      ],
      authors: { code: writer, tests: { provider: "openai", model: "gpt" } },
    };
    expect(await refused("save_topic_kit_project", { ...project, revision })).toContain("confirm");
    const saved = await ok("save_topic_kit_project", { ...project, revision, confirm: true });
    revision = saved.topicRevision as string;
    expect((saved.project as { status: string }).status).toBe("draft");

    const approve = { id: topic.id, key: "app", revision };
    expect(await refused("approve_topic_kit_project", approve)).toContain("confirm");
    const approved = await ok("approve_topic_kit_project", { ...approve, confirm: true });
    expect((approved.project as { status: string }).status).toBe("approved");
    revision = approved.topicRevision as string;

    const composed = await ok("compose_topic_kit_course", {
      id: topic.id,
      key: "app",
      revision,
      items: [{ part: "project", milestone: "start" }],
    });
    expect(composed.composition).toMatchObject({ id: expect.any(String) });
    revision = composed.topicRevision as string;

    // A draft course needs an approved block: the route says so, nothing is made.
    expect(await refused("course_from_topic_kit", { id: topic.id, revision, confirm: true })).toContain(
      "kit_nothing_approved",
    );

    // The person changes the template in the course studio: the agent's change on what it read before is refused.
    revision = ((await ok("get_topic_kit", { id: topic.id })).topic as { revision: string }).revision;
    const { id: _id, key: _key, ...template } = project;
    const byHand = await rest(trainer.token, "PUT", `/v1/admin/kits/${topic.id}/projects/app`, {
      ...template,
      summary: "Von Hand geändert.",
    });
    expect(byHand.statusCode, byHand.body).toBe(200);
    expect(await refused("save_topic_kit_project", { ...project, revision, confirm: true })).toContain("kit_changed");
  });

  it("refuses a change on a revision that is no longer current, so a change sent twice lands once", async () => {
    const topic = (await ok("create_topic_kit", { key: `${key}-twice`, title: "Zweimal" })).topic as {
      id: string;
      revision: string;
    };
    const revision = (
      await ok("save_topic_kit_competencies", {
        id: topic.id,
        revision: topic.revision,
        competencies: [{ key: "eins", title: "Eins", observable: "kann eins", level: "beginner", evidence: "eins" }],
      })
    ).topicRevision as string;
    // The same change again, on the revision it was read at: refused.
    const save = { id: topic.id, key: "eins", title: "Eins", competencies: [{ key: "eins" }] };
    const now = (await ok("save_topic_kit_block", { ...save, revision })).topicRevision as string;
    expect(await refused("save_topic_kit_block", { ...save, revision })).toContain("kit_changed");

    // A version sent twice on the same revision is made once.
    const draft = { id: topic.id, key: "eins", revision: now, author: writer, body };
    const made = await ok("create_topic_kit_version", draft);
    expect(await refused("create_topic_kit_version", draft)).toContain("kit_changed");
    const [counted] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from kit_block_versions v join kit_blocks b on b.id = v.block_id
      where b.topic_id = ${topic.id} and b.key = 'eins'`;
    expect(counted!.n).toBe(1);

    // Two quick changes, each on the revision of the answer before, both land (the revision is kept to the
    // microsecond in the database, never cut to a millisecond); the first's revision is then stale.
    const v = made.version as { id: string; revision: string };
    const one = await ok("update_topic_kit_version", { id: v.id, revision: v.revision, author: writer, body });
    const r1 = (one.version as { revision: string }).revision;
    const two = await ok("update_topic_kit_version", { id: v.id, revision: r1, author: writer, body });
    const r2 = (two.version as { revision: string }).revision;
    expect(r2).not.toBe(r1);
    expect(await refused("update_topic_kit_version", { id: v.id, revision: r1, author: writer, body })).toContain(
      "kit_changed",
    );
    expect(await refused("delete_topic_kit_version", { id: v.id, revision: r1, confirm: true })).toContain(
      "kit_changed",
    );
    await ok("delete_topic_kit_version", { id: v.id, revision: r2, confirm: true });
  });

  it("holds on the REST API too: a revision, an author and no translation; a person signed in works as before", async () => {
    const created = await rest(trainer.token, "POST", "/v1/admin/kits", { key: `${key}-rest`, title: "Direkt" });
    expect(created.statusCode, created.body).toBe(201);
    const topic = created.json().topic as { id: string; revision: string };
    const agent = asAgent(trainer);
    const change = { description: "geändert" };

    const missing = await rest(agent, "PATCH", `/v1/admin/kits/${topic.id}`, change);
    expect(missing.statusCode).toBe(428);
    expect(missing.json().error).toBe("kit_revision_required");
    expect((await rest(agent, "PATCH", `/v1/admin/kits/${topic.id}`, change, "gestern")).json().error).toBe(
      "kit_revision_invalid",
    );
    const done = await rest(agent, "PATCH", `/v1/admin/kits/${topic.id}`, change, `"${topic.revision}"`);
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json().topicRevision).toBe(done.json().topic.revision);
    const stale = await rest(agent, "PATCH", `/v1/admin/kits/${topic.id}`, change, topic.revision);
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ error: "kit_changed" });

    // The person in the course studio needs no revision.
    const own = await rest(trainer.token, "PATCH", `/v1/admin/kits/${topic.id}`, { description: "von Hand" });
    expect(own.statusCode, own.body).toBe(200);
    expect(own.json()).not.toHaveProperty("topicRevision");
    let revision = own.json().topic.revision as string;

    revision = (
      await rest(
        agent,
        "PUT",
        `/v1/admin/kits/${topic.id}/competencies`,
        {
          competencies: [{ key: "zwei", title: "Zwei", observable: "kann zwei", level: "beginner", evidence: "zwei" }],
        },
        revision,
      )
    ).json().topicRevision;
    revision = (
      await rest(
        agent,
        "PUT",
        `/v1/admin/kits/${topic.id}/blocks/zwei`,
        { title: "Zwei", competencies: [{ key: "zwei" }] },
        revision,
      )
    ).json().topicRevision;
    // A version an agent writes names its author.
    const anonymous = await rest(agent, "POST", `/v1/admin/kits/${topic.id}/blocks/zwei/versions`, { body }, revision);
    expect(anonymous.statusCode).toBe(400);
    expect(anonymous.json().error).toBe("agent_author_required");

    // Composing in another language would start a translation: an agent translates first, with its estimate.
    const compose = await rest(
      agent,
      "POST",
      `/v1/admin/kits/${topic.id}/projects/nix/compositions`,
      { items: [{ part: "project", milestone: "eins" }], language: "en", translate: true },
      revision,
    );
    expect(compose.statusCode).toBe(409);
    expect(compose.json().error).toBe("agent_compose_translate");
    expect(await ctx.services.sql`select 1 from kit_jobs where topic_id = ${topic.id}`).toHaveLength(0);
  });

  it("refuses another organisation's topic as if it weren't there", async () => {
    const other = await signup(ctx.app);
    const theirs = await rest(other.token, "POST", "/v1/admin/kits", { key: `${key}-other`, title: "Fremd" });
    expect(theirs.statusCode, theirs.body).toBe(201);
    const topic = theirs.json().topic as { id: string; revision: string };
    const res = await call(secret, "update_topic_kit", { id: topic.id, revision: topic.revision, title: "Meins" });
    expect(res.isError).toBe(true);
    const [row] = await ctx.services.sql<{ title: string }[]>`select title from kit_topics where id = ${topic.id}`;
    expect(row!.title).toBe("Fremd");
  });

  it("lets agents create only so many topics a day per organisation (runtime setting)", async () => {
    const own = await signup(ctx.app);
    const teacher = await addUser(ctx.app, own, "trainer");
    const token = await tokenFor(teacher);
    await ctx.services.sql`
      insert into platform_settings (key, value, updated_by) values ('agentKitLimits', ${ctx.services.sql.json({ topicsPerDay: 1 })}, ${null})
      on conflict (key) do update set value = excluded.value`;
    try {
      const first = await call(token, "create_topic_kit", { key: `${key}-limit-1`, title: "Erstes" });
      expect(first.isError, first.content[0]?.text).toBeUndefined();
      expect(await refused("create_topic_kit", { key: `${key}-limit-2`, title: "Zweites" }, token)).toContain(
        "agent_kit_limit",
      );
      // A person in the course studio isn't counted or held.
      const byHand = await rest(teacher.token, "POST", "/v1/admin/kits", { key: `${key}-limit-3`, title: "Drittes" });
      expect(byHand.statusCode, byHand.body).toBe(201);
    } finally {
      await ctx.services.sql`delete from platform_settings where key = 'agentKitLimits'`;
    }
  });
});

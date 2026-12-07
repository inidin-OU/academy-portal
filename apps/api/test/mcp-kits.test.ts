import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, OPERATOR_PASSWORD, signup, type TestContext } from "./helpers.js";
import type { Claims } from "../src/auth/plugin.js";
import { TOOLS } from "../src/modules/mcp/tools.js";
import { kitTools } from "../src/modules/mcp/tools-kits.js";
import { exclusionOf, routeKey } from "../src/modules/mcp/coverage.js";

/**
 * Trainers drive the organisation's course factory through MCP (ADR 0530, part 1): they read its topic
 * kits, runs and unit reviews and carry out a person's decisions; continuing a run at its cost cap
 * stays the person's step in the portal, on the REST API too.
 */

let ctx: TestContext;
let org: AuthResponse & { slug: string };
let trainer: AuthResponse;
let topicId = "";
let versionId = "";
const key = `mcp-kits-${randomBytes(3).toString("hex")}`;

beforeAll(async () => {
  ctx = await createTestApp();
  org = await signup(ctx.app);
  trainer = await addUser(ctx.app, org, "trainer");
}, 60_000);
afterAll(async () => {
  const sql = ctx.services.sql;
  const ids = (await sql<{ id: string }[]>`select id from kit_topics where key like ${`${key}%`}`).map((t) => t.id);
  for (const table of ["kit_projects", "kit_modules", "kit_blocks", "kit_jobs"])
    await sql`delete from ${sql(table)} where topic_id = any(${ids}::uuid[])`;
  await sql`delete from kit_topics where id = any(${ids}::uuid[])`;
  await ctx.close();
});

const rest = (token: string, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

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
const rpc = (secret: string, method: string, params?: object) =>
  ctx.app.inject({
    method: "POST",
    url: "/v1/mcp",
    headers: {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    payload: { jsonrpc: "2.0", id: ++rpcId, method, ...(params ? { params } : {}) },
  });
const call = async (secret: string, name: string, args: object = {}) => {
  const res = await rpc(secret, "tools/call", { name, arguments: args });
  expect(res.statusCode).toBe(200);
  return res.json().result as {
    content: { type: string; text: string }[];
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
};
const toolNames = async (secret: string) =>
  ((await rpc(secret, "tools/list")).json().result.tools as { name: string }[]).map((t) => t.name);

/** A new version of the topic's block, as a model wrote it: its id. */
async function version() {
  const made = await rest(trainer.token, "POST", `/v1/admin/kits/${topicId}/blocks/batch/versions`, {
    author: { provider: "anthropic", model: "claude" },
    body: { objectives: ["Einen Lauf starten"], explanation: "So starten Sie einen Lauf." },
  });
  expect(made.statusCode, made.body).toBe(201);
  return made.json().version.id as string;
}

/** A run of the topic waiting where a person decides: at a step, or at its cost cap. */
async function waitingJob(reason: "step" | "cost") {
  const [row] = await ctx.services.sql<{ id: string }[]>`
    insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, status, wait_reason, output)
    values (${topicId}, 'plan', 'objectives', '{}'::jsonb, 1, ${reason === "step"}, 'waiting', ${reason},
      ${reason === "step" ? ctx.services.sql.json({ stage: "objectives", returnTo: "objectives", data: {} }) : null})
    returning id
  `;
  return row!.id;
}

describe("the course factory's tools (ADR 0530)", () => {
  // The topic and its first version for every case here, so that the cases pass in any order.
  beforeAll(async () => {
    const made = await rest(trainer.token, "POST", "/v1/admin/kits", { key, title: "Batch-Läufe" });
    expect(made.statusCode, made.body).toBe(201);
    topicId = made.json().topic.id;
    await rest(trainer.token, "PUT", `/v1/admin/kits/${topicId}/competencies`, {
      competencies: [
        { key: "batch", title: "Batch", observable: "startet einen Lauf", level: "beginner", evidence: "ein Lauf" },
      ],
    });
    await rest(trainer.token, "PUT", `/v1/admin/kits/${topicId}/blocks/batch`, {
      title: "Batch",
      competencies: [{ key: "batch" }],
    });
    versionId = await version();
  });

  it("are tools of the teaching toolset, each with its route, none of them excluded", () => {
    for (const tool of kitTools) {
      expect(TOOLS.get(tool.name)).toBe(tool);
      expect(tool.permission).toBe("teach");
      expect(exclusionOf(routeKey(tool.method, tool.path))).toBeUndefined();
    }
    // Every deciding tool asks for the person's word; a building tool names the revision it read (part 3).
    for (const tool of kitTools.filter((t) => t.method !== "GET")) {
      if (tool.dangerous) expect(tool.input.shape, tool.name).toHaveProperty("confirm");
      else if (tool.name !== "create_topic_kit") expect(tool.input.shape, tool.name).toHaveProperty("revision");
    }
    for (const name of ["approve_topic_kit_step", "return_topic_kit_step", "approve_topic_kit_version"])
      expect(TOOLS.get(name)!.dangerous, name).toBe(true);
    // Only the starts take a cap, never with a default, and each with what the person confirmed (part 2).
    const starts = kitTools.filter((t) => "costCap" in t.input.shape).map((t) => t.name);
    expect(starts.sort()).toEqual(["start_topic_kit_block", "start_topic_kit_blocks", "start_topic_kit_translation"]);
    for (const name of starts) {
      const shape = TOOLS.get(name)!.input.shape;
      expect(shape).toHaveProperty("confirmed");
      expect(shape.costCap.safeParse(undefined).success).toBe(false);
    }
    // Going on at the cap, runs without an estimate, sources and deleting a topic have their reasons.
    for (const [method, path] of [
      ["POST", "/v1/admin/kits/jobs/{id}/resume"],
      ["POST", "/v1/admin/kits/jobs/{id}/retry"],
      ["POST", "/v1/admin/kits/{id}/plan"],
      ["POST", "/v1/admin/kits/sources"],
      ["DELETE", "/v1/admin/kits/{id}"],
    ] as const)
      expect(exclusionOf(routeKey(method, path))?.reason, `${method} ${path}`).toBeTruthy();
    expect(exclusionOf(routeKey("POST", "/v1/admin/kits/jobs/{id}/resume"))?.reason).toContain("refuses access tokens");
  });

  it("let a trainer read the topic kits, a version's units and the runs", async () => {
    const secret = await tokenFor(trainer);
    expect(await toolNames(secret)).toEqual(
      expect.arrayContaining(["list_topic_kits", "topic_kit_version", "approve_topic_kit_step"]),
    );
    const topics = (await call(secret, "list_topic_kits")).structuredContent!.topics as { id: string }[];
    expect(topics.map((t) => t.id)).toContain(topicId);
    const topic = (await call(secret, "get_topic_kit", { id: topicId })).structuredContent!.topic as {
      blockList: { key: string }[];
    };
    expect(topic.blockList.map((b) => b.key)).toEqual(["batch"]);
    const seen = (await call(secret, "topic_kit_version", { id: versionId })).structuredContent!.version as {
      id: string;
      unitResults: unknown[];
      gaps: string[];
    };
    expect(seen).toMatchObject({ id: versionId, unitResults: [] });
    expect(seen.gaps.length).toBeGreaterThan(0);
    expect((await call(secret, "topic_kit_block", { id: topicId, key: "batch" })).isError).toBeUndefined();

    const waiting = await waitingJob("cost");
    const jobs = (await call(secret, "topic_kit_jobs", { id: topicId })).structuredContent!.jobs as {
      id: string;
      waitReason: string;
    }[];
    expect(jobs).toContainEqual(expect.objectContaining({ id: waiting, waitReason: "cost" }));
    expect((await call(secret, "topic_kit_job", { id: waiting })).structuredContent!.job).toMatchObject({
      status: "waiting",
      costCap: 1,
    });
  });

  it("aren't a learner's, and a read-only token only reads", async () => {
    const learner = await addUser(ctx.app, org, "student");
    expect(await toolNames(await tokenFor(learner))).not.toContain("list_topic_kits");

    const readOnly = await tokenFor(trainer, { readOnly: true });
    const names = await toolNames(readOnly);
    expect(names).toContain("topic_kit_job");
    expect(names).not.toContain("approve_topic_kit_step");
    const job = await waitingJob("step");
    expect(
      (await call(readOnly, "call_tool", { name: "approve_topic_kit_step", arguments: { id: job, confirm: true } }))
        .isError,
    ).toBe(true);
  });

  it("carry out a person's decision on a step only with confirm, and the log names the agent", async () => {
    const secret = await tokenFor(trainer);
    const job = await waitingJob("step");
    expect((await call(secret, "approve_topic_kit_step", { id: job })).isError).toBe(true);
    const released = await call(secret, "approve_topic_kit_step", { id: job, confirm: true });
    expect(released.isError, released.content[0]?.text).toBeUndefined();
    expect((released.structuredContent!.job as { status: string }).status).toBe("queued");

    const other = await waitingJob("step");
    const returned = await call(secret, "return_topic_kit_step", {
      id: other,
      feedback: "Bitte mehr Praxisbeispiele.",
      confirm: true,
    });
    expect(returned.isError, returned.content[0]?.text).toBeUndefined();

    const stop = await waitingJob("step");
    expect((await call(secret, "cancel_topic_kit_job", { id: stop, confirm: true })).isError).toBeUndefined();

    const entries = await ctx.services.sql<{ action: string; details: Record<string, unknown> }[]>`
      select action, details from audit_log where tenant_id = ${org.user.tenantId} and details->>'target' = any(${[
        `kit_job:${job}`,
        `kit_job:${other}`,
        `kit_job:${stop}`,
      ]}::text[]) order by seq
    `;
    expect(entries.map((e) => e.action)).toEqual(["kit.step_approved", "kit.step_returned", "kit.job_cancelled"]);
    for (const e of entries) expect(e.details).toMatchObject({ via: "agent" });

    // The same decision in the portal, signed in, is the person's own: no agent in the log.
    const own = await waitingJob("step");
    expect((await rest(trainer.token, "POST", `/v1/admin/kits/jobs/${own}/approve`)).statusCode).toBe(200);
    const [mine] = await ctx.services.sql<{ details: Record<string, unknown> }[]>`
      select details from audit_log where tenant_id = ${org.user.tenantId} and details->>'target' = ${`kit_job:${own}`}
    `;
    expect(mine!.details).not.toHaveProperty("via");
  });

  it("approve a version only as the route does: with every check made", async () => {
    const secret = await tokenFor(trainer);
    // A version of its own: blocking it must not change what the other cases read.
    const versionId = await version();
    const refused = await call(secret, "approve_topic_kit_version", { id: versionId, confirm: true });
    expect(refused.isError).toBe(true);
    const blocked = await call(secret, "block_topic_kit_version", {
      id: versionId,
      reason: "Falscher Befehl im Beispiel",
      confirm: true,
    });
    expect(blocked.isError, blocked.content[0]?.text).toBeUndefined();
    expect((blocked.structuredContent!.version as { status: string }).status).toBe("blocked");
  });

  it("never let a run go on at its cost cap: resume refuses access tokens, also on the REST API", async () => {
    const secret = await tokenFor(trainer);
    const job = await waitingJob("cost");
    expect(TOOLS.has("resume_topic_kit_job")).toBe(false);

    // call_tool knows no tool for it, and the route refuses the token directly.
    const unknown = await rpc(secret, "tools/call", {
      name: "call_tool",
      arguments: { name: "resume_topic_kit_job", arguments: { id: job } },
    });
    expect(unknown.json().error).toBeTruthy();
    expect((await rest(secret, "POST", `/v1/admin/kits/jobs/${job}/resume`, { costCap: 5 })).statusCode).toBe(403);
    // A request made for an agent (as MCP runs a tool, or the learning app's token) is refused by the route itself.
    const claims = ctx.app.jwt.decode<Record<string, unknown>>(trainer.token)!;
    const { iat: _iat, exp: _exp, sid: _sid, ...person } = claims;
    const asAgent = ctx.app.jwt.sign({ ...person, via: "access_token" } as Claims, { expiresIn: "5m" });
    const direct = await rest(asAgent, "POST", `/v1/admin/kits/jobs/${job}/resume`, { costCap: 5 });
    expect(direct.statusCode).toBe(403);
    expect(direct.json().error).toBe("resume_in_person");
    const [still] = await ctx.services.sql<{ status: string; costCap: number }[]>`
      select status, cost_cap_eur::float8 as cost_cap from kit_jobs where id = ${job}
    `;
    expect(still).toEqual({ status: "waiting", costCap: 1 });

    // The person, signed in, goes on with a higher cap.
    const resumed = await rest(trainer.token, "POST", `/v1/admin/kits/jobs/${job}/resume`, { costCap: 5 });
    expect(resumed.statusCode, resumed.body).toBe(200);
  });
});

describe("starting the factory's runs through an agent (ADR 0530 part 2)", () => {
  let asAgent = "";

  /** The organisation's block estimate as the factory keeps it. */
  const estimate = (eur: number, issues: unknown[] = []) =>
    ctx.services.sql`
      insert into ai_cost_estimates (tenant_id, kind, eur, detail, computed_at)
      values (${org.user.tenantId}, 'kit_block', ${eur}, ${ctx.services.sql.json({
        eur,
        basis: "history",
        jobs: 5,
        otherEur: 0,
        parts: [],
        complete: true,
        issues,
        effortFactors: {},
        computedAt: new Date(0).toISOString(),
      } as never)}, now())
      on conflict (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), kind)
      do update set eur = excluded.eur, detail = excluded.detail, computed_at = excluded.computed_at
    `;

  let made = 0;
  /** Each case its own topic with three blocks and no runs: the cases pass in any order. */
  async function runsTopic() {
    const res = await rest(trainer.token, "POST", "/v1/admin/kits", { key: `${key}-runs-${++made}`, title: "Läufe" });
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json().topic.id as string;
    await rest(trainer.token, "PUT", `/v1/admin/kits/${id}/competencies`, {
      competencies: [{ key: "a", title: "A", observable: "kann A", level: "beginner", evidence: "A" }],
    });
    for (const block of ["eins", "zwei", "drei"])
      await rest(trainer.token, "PUT", `/v1/admin/kits/${id}/blocks/${block}`, {
        title: block,
        competencies: [{ key: "a" }],
      });
    return id;
  }

  beforeAll(() => {
    const claims = ctx.app.jwt.decode<Record<string, unknown>>(trainer.token)!;
    const { iat: _iat, exp: _exp, sid: _sid, ...person } = claims;
    asAgent = ctx.app.jwt.sign({ ...person, via: "access_token" } as Claims, { expiresIn: "5m" });
  });

  it("refuses an agent's start without what the person confirmed, and one that can't be counted", async () => {
    const topic = await runsTopic();
    const url = `/v1/admin/kits/${topic}/blocks/eins/jobs`;
    const bare = await rest(asAgent, "POST", url, { kind: "write", costCap: 2 });
    expect(bare.statusCode).toBe(400);
    expect(bare.json().error).toBe("agent_start_unconfirmed");

    await estimate(0.8, [{ kind: "no_price", task: "review" }]);
    const confirmed = { estimateEur: 0.8, costCap: 2 };
    expect((await rest(asAgent, "POST", url, { kind: "write", costCap: 2, confirmed })).json().error).toBe(
      "estimate_incomplete",
    );
    // Checking a draft has no estimate: in the course studio only.
    await estimate(0.8);
    expect((await rest(asAgent, "POST", url, { kind: "check", costCap: 2, confirmed })).json().error).toBe(
      "agent_start_no_estimate",
    );
    // A cap other than the one confirmed.
    expect((await rest(asAgent, "POST", url, { kind: "write", costCap: 3, confirmed })).json().error).toBe(
      "agent_start_cap",
    );
  });

  it("starts a block's writing with the estimate shown and the cap confirmed, and the log says so", async () => {
    const topic = await runsTopic();
    await estimate(0.8);
    const secret = await tokenFor(trainer);
    const stale = await call(secret, "start_topic_kit_block", {
      id: topic,
      key: "eins",
      costCap: 2,
      confirmed: { estimateEur: 0.5, costCap: 2 },
      confirm: true,
    });
    expect(stale.isError).toBe(true);
    expect(stale.content[0]!.text).toContain("estimate_changed");
    expect(stale.content[0]!.text).toContain("0.80");

    const started = await call(secret, "start_topic_kit_block", {
      id: topic,
      key: "eins",
      costCap: 2,
      confirmed: { estimateEur: 0.8, costCap: 2 },
      confirm: true,
    });
    expect(started.isError, started.content[0]?.text).toBeUndefined();
    const job = started.structuredContent!.job as { id: string; kind: string; costCap: number };
    expect(job).toMatchObject({ kind: "write", costCap: 2 });
    const [row] = await ctx.services.sql<{ log: { note: string }[] }[]>`select log from kit_jobs where id = ${job.id}`;
    expect(row!.log.map((l) => l.note)).toContain(
      "started by an AI agent on the person's word: estimate 0.80 €, cap 2.00 € per run",
    );
    const [entry] = await ctx.services.sql<{ details: Record<string, unknown> }[]>`
      select details from audit_log where tenant_id = ${org.user.tenantId} and action = 'kit.job_started'
        and details->>'target' = ${`kit_job:${job.id}`}
    `;
    expect(entry!.details).toMatchObject({ via: "agent", costCap: 2 });
  });

  it("writes every due block only with their number and total as shown", async () => {
    const topic = await runsTopic();
    // "eins" has a run already (the person's own, in the course studio) and is skipped.
    const own = await rest(trainer.token, "POST", `/v1/admin/kits/${topic}/blocks/eins/jobs`, {
      kind: "write",
      costCap: 2,
    });
    expect(own.statusCode, own.body).toBe(201);
    await estimate(0.8);
    const secret = await tokenFor(trainer);
    // No block has a version yet, so all three are due (2.40 €).
    const wrong = await call(secret, "start_topic_kit_blocks", {
      id: topic,
      costCap: 2,
      confirmed: { estimateEur: 1.6, costCap: 2, blocks: 2 },
      confirm: true,
    });
    expect(wrong.isError).toBe(true);
    expect(wrong.content[0]!.text).toContain("estimate_changed");
    const started = await call(secret, "start_topic_kit_blocks", {
      id: topic,
      costCap: 2,
      confirmed: { estimateEur: 2.4, costCap: 2, blocks: 3 },
      confirm: true,
    });
    expect(started.isError, started.content[0]?.text).toBeUndefined();
    expect((started.structuredContent!.started as string[]).sort()).toEqual(["drei", "zwei"]);
    expect(started.structuredContent!.skipped).toEqual(["eins"]);
    const logs = await ctx.services.sql<{ log: { note: string }[] }[]>`
      select j.log from kit_jobs j join kit_blocks b on b.id = j.block_id
      where j.topic_id = ${topic} and b.key = any(${["zwei", "drei"]}::text[])
    `;
    for (const { log } of logs)
      expect(log.map((l) => l.note)).toContain(
        "started by an AI agent on the person's word: estimate 2.40 € for 3 blocks, cap 2.00 € per run",
      );
  });

  it("translates only with the language's estimate as shown", async () => {
    const topic = await runsTopic();
    const secret = await tokenFor(trainer);
    const refused = await call(secret, "start_topic_kit_translation", {
      id: topic,
      language: "en",
      costCap: 5,
      confirmed: { estimateEur: 99, costCap: 5 },
      confirm: true,
    });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]!.text).toContain("estimate_changed");
  });

  it("leaves the person's own starts in the course studio as they were", async () => {
    const topic = await runsTopic();
    const own = await rest(trainer.token, "POST", `/v1/admin/kits/${topic}/plan`, {
      goal: "Batch-Läufe sicher starten",
      audience: "Neue Kolleginnen und Kollegen",
      costCap: 1,
    });
    expect(own.statusCode, own.body).toBe(201);
    const [row] = await ctx.services.sql<{ log: { note: string }[] }[]>`
      select log from kit_jobs where id = ${own.json().job.id}
    `;
    expect(row!.log.map((l) => l.note).join(" ")).not.toContain("AI agent");
  });
});

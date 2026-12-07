import { createPublicAiTestApp } from "./public-fixtures.js";
/** Gateway routing, authenticated sessions, model budgets and sealed project logs. */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LabModelLogView, LabProject, LabTask } from "@academy/contracts";
import { registerNode } from "../src/labs/nodes.js";
import { reserveLabCall, settleLabCall } from "../src/labs/model-budget.js";
import { LabModelLog } from "../src/labs/model-log.js";
import { addUser, bearer, platformAccountSession, signup, type TestContext } from "./helpers.js";

/**
 * The lab AI gateway (ADR 0550): a node asks for its running session with the model bridge; the agent's
 * request goes to the course's AI in OpenAI's dialect, within the limits; each call is kept sealed in the
 * project's log, read by the person and the class's trainers only.
 */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createPublicAiTestApp();
}, 60_000);
afterAll(() => ctx.close());

const tools = [
  {
    type: "function",
    function: {
      name: "mail_search",
      description: "Search the mailbox",
      parameters: { type: "object", properties: {} },
    },
  },
];
const ask = (text: string, extra: object = {}) => ({
  model: "fast",
  messages: [{ role: "user", content: text }],
  tools,
  ...extra,
});

async function nodeNamed(prefix: string) {
  return registerNode(ctx.services.sql, { name: `${prefix}-${randomBytes(3).toString("hex")}` });
}

/** A running session of the project on the node, with the model bridge unless said otherwise. */
async function sessionOf(
  project: { id: string; tenantId: string | null },
  who: { userId: string } | { accountId: string },
  nodeId: string,
  { bridge = true, status = "running" } = {},
): Promise<string> {
  const sql = ctx.services.sql;
  await sql`update lab_sessions set status = 'stopped' where project_id = ${project.id} and status in ('starting', 'running', 'stopping')`;
  const [row] = await sql<{ id: string }[]>`
    insert into lab_sessions (tenant_id, project_id, user_id, account_id, node_id, image, spec, status)
    values (${project.tenantId}, ${project.id}, ${"userId" in who ? who.userId : null}, ${"accountId" in who ? who.accountId : null},
            ${nodeId}, 'academy-lab/workplace:latest', ${sql.json({ modelBridge: bridge } as never)}, ${status})
    returning id`;
  return row!.id;
}

const chat = (token: string, sessionId: string, payload: object) =>
  ctx.app.inject({
    method: "POST",
    url: `/v1/lab-nodes/sessions/${sessionId}/model/chat/completions`,
    headers: bearer(token),
    payload,
  });

describe("the lab AI gateway", () => {
  it("seals an excerpt of a long turn and preserves the full call and settled usage", async () => {
    const owner = await signup(ctx.app);
    const sql = ctx.services.sql;
    const [row] = await sql<{ id: string }[]>`
      insert into lab_projects (tenant_id, owner_id, title, language)
      values (${owner.user.tenantId}, ${owner.user.id}, 'Transcript', 'python') returning id`;
    if (!row) throw new Error("fixture project missing");
    const project = { ...row, tenantId: owner.user.tenantId };
    const node = await nodeNamed("transcript");
    const sessionId = await sessionOf(project, { userId: owner.user.id }, node.node.id);
    const reply = await chat(node.token, sessionId, ask("苗".repeat(334_000)));
    expect(reply.statusCode).toBe(200);
    const { model, usage } = reply.json();
    const log = await ctx.app.inject({
      method: "GET",
      url: `/v1/lab-projects/${project.id}/model-calls`,
      headers: bearer(owner.token),
    });
    expect(log.statusCode).toBe(200);
    const view = log.json() as LabModelLogView;
    expect(view.total.calls).toBe(1);
    expect(view.calls[0]).toMatchObject({
      role: "fast",
      model,
      status: "ok",
      toolCalls: 1,
      unreadable: false,
      inputTokens: usage.prompt_tokens,
      outputTokens: usage.completion_tokens,
      request: { truncated: true, messages: [{ role: "user", truncated: true }] },
    });
    expect(view.calls[0]!.costEur).toBeCloseTo(usage.cost, 6);
    const [charge] = await sql<{ actual: number }[]>`
      select ch.actual_eur::float8 as actual from lab_model_calls c
      join lab_model_charges ch on ch.id = c.budget_charge_id where c.session_id = ${sessionId}`;
    expect(charge?.actual).toBeCloseTo(usage.cost, 6);
  });

  it("settles independently of the conversation log and reserves a shared budget once", async () => {
    const owner = await signup(ctx.app);
    const sql = ctx.services.sql;
    const [project] = await sql<{ id: string }[]>`
      insert into lab_projects (tenant_id, owner_id, title, language)
      values (${owner.user.tenantId}, ${owner.user.id}, 'Budget', 'python') returning id`;
    if (!project) throw new Error("fixture project missing");
    const node = await nodeNamed("budget");
    const id = await sessionOf({ ...project, tenantId: owner.user.tenantId }, { userId: owner.user.id }, node.node.id);
    const logger = vi.spyOn(LabModelLog.prototype, "write").mockRejectedValueOnce(new Error("test log unavailable"));
    try {
      const response = await chat(node.token, id, ask("Hello"));
      expect(response.statusCode).toBe(200);
      const [charge] = await sql<{ actual: number }[]>`
        select actual_eur::float8 as actual from lab_model_charges where session_id = ${id}`;
      expect(charge?.actual).toBe(response.json().usage.cost);
      expect(await sql`select id from lab_model_calls where session_id = ${id}`).toHaveLength(0);
    } finally {
      logger.mockRestore();
    }

    const session = { id, projectId: project.id, userId: owner.user.id, accountId: null, sessionEur: 1, dayEur: 1 };
    const dayStart = new Date(0);
    const reserve = () => reserveLabCall(sql, session, dayStart);
    const reservations = await Promise.all([reserve(), reserve()]);
    expect(reservations.filter((entry) => entry.denied === "pending")).toHaveLength(1);
    const claim = reservations.find((entry) => entry.id)?.id;
    if (!claim) throw new Error("expected one successful reservation");
    await settleLabCall(sql, claim, 1);
    await settleLabCall(sql, claim, 1);
    await expect(settleLabCall(sql, claim, 0)).rejects.toThrow("different cost");
    expect(await reserve()).toEqual({ denied: "session" });
    expect(await reserveLabCall(sql, { ...session, sessionEur: 3 }, dayStart)).toEqual({ denied: "day" });
  });
  it("answers only a node's own running session with the model bridge, in OpenAI's errors", async () => {
    const owner = await signup(ctx.app);
    const sql = ctx.services.sql;
    const [p] = await sql<{ id: string }[]>`
      insert into lab_projects (tenant_id, owner_id, title, language) values (${owner.user.tenantId}, ${owner.user.id}, 'Office', 'python') returning id`;
    const project = { id: p!.id, tenantId: owner.user.tenantId };
    const mine = await nodeNamed("gw-a");
    const other = await nodeNamed("gw-b");
    const session = await sessionOf(project, { userId: owner.user.id }, mine.node.id);

    const anonymous = await ctx.app.inject({
      method: "POST",
      url: `/v1/lab-nodes/sessions/${session}/model/chat/completions`,
      payload: ask("hi"),
    });
    expect(anonymous.statusCode).toBe(401);
    const foreign = await chat(other.token, session, ask("hi"));
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json().error).toMatchObject({ code: "session_not_found", type: "invalid_request_error" });
    expect((await chat(mine.token, "not-a-uuid", ask("hi"))).json().error.code).toBe("session_not_found");

    const models = await ctx.app.inject({
      method: "GET",
      url: `/v1/lab-nodes/sessions/${session}/model/models`,
      headers: bearer(mine.token),
    });
    expect(models.json().data.map((m: { id: string }) => m.id)).toEqual(["standard", "fast", "reasoning"]);

    const bad = await chat(mine.token, session, {
      messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "https://x.example/a.png" } }] }],
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe("invalid_request");

    const plain = await sessionOf(project, { userId: owner.user.id }, mine.node.id, { bridge: false });
    expect((await chat(mine.token, plain, ask("hi"))).json().error.code).toBe("model_bridge_off");
    const stopped = await sessionOf(project, { userId: owner.user.id }, mine.node.id, { status: "stopped" });
    expect((await chat(mine.token, stopped, ask("hi"))).json().error.code).toBe("session_not_running");
  });

  it("answers with tool calls, streamed or whole, records the usage and keeps each call sealed in the project", async () => {
    const owner = await signup(ctx.app);
    const sql = ctx.services.sql;
    const [p] = await sql<{ id: string }[]>`
      insert into lab_projects (tenant_id, owner_id, title, language) values (${owner.user.tenantId}, ${owner.user.id}, 'Office', 'python') returning id`;
    const project = { id: p!.id, tenantId: owner.user.tenantId };
    const node = await nodeNamed("gw-c");
    const session = await sessionOf(project, { userId: owner.user.id }, node.node.id);

    const whole = await chat(node.token, session, ask("Find the invoice from Anna"));
    expect(whole.statusCode, whole.body).toBe(200);
    const completion = whole.json();
    expect(completion.object).toBe("chat.completion");
    expect(completion.choices[0].finish_reason).toBe("tool_calls");
    expect(completion.choices[0].message.tool_calls[0].function.name).toBe("mail_search");
    // The call's cost goes to the agent with the usage (B1).
    expect(typeof completion.usage.cost).toBe("number");

    const streamed = await chat(
      node.token,
      session,
      ask("Thanks", {
        stream: true,
        stream_options: { include_usage: true },
        messages: [
          { role: "user", content: "Find the invoice from Anna" },
          { role: "assistant", content: null, tool_calls: completion.choices[0].message.tool_calls },
          { role: "tool", tool_call_id: completion.choices[0].message.tool_calls[0].id, content: "[]" },
        ],
      }),
    );
    expect(streamed.statusCode).toBe(200);
    expect(streamed.headers["content-type"]).toMatch(/text\/event-stream/);
    const events = streamed.body.split("\n\n").filter(Boolean);
    expect(events.at(-1)).toBe("data: [DONE]");
    const text = events
      .slice(0, -1)
      .map((e) => JSON.parse(e.slice("data: ".length)) as { choices: { delta?: { content?: string } }[] })
      .map((c) => c.choices[0]?.delta?.content ?? "")
      .join("");
    expect(text).toBe("Done: the tool answered.");
    // The last part before [DONE] is the gateway's usage, with the cost (B1).
    const last = JSON.parse(events.at(-2)!.slice("data: ".length)) as { choices: unknown[]; usage: { cost: number } };
    expect(last.choices).toEqual([]);
    expect(typeof last.usage.cost).toBe("number");

    const usage = await sql<{ feature: string; purpose: string; userId: string }[]>`
      select feature, purpose, user_id from ai_usage where tenant_id = ${owner.user.tenantId} and feature = 'lab_workplace'`;
    expect(usage).toHaveLength(2);
    expect(usage[0]).toMatchObject({ purpose: "lab.workplace", userId: owner.user.id });

    // The log keeps nothing readable outside its seal.
    const rows = await sql<{ role: string; stream: boolean; toolCalls: number; sealed: unknown }[]>`
      select role, stream, tool_calls, sealed from lab_model_calls where project_id = ${project.id} order by id`;
    expect(rows.map((r) => [r.role, r.stream, r.toolCalls])).toEqual([
      ["fast", false, 1],
      ["fast", true, 0],
    ]);
    expect(JSON.stringify(rows.map((r) => r.sealed))).not.toContain("Anna");

    // The owner reads it opened; another person of the organisation doesn't.
    const log = await ctx.app.inject({
      method: "GET",
      url: `/v1/lab-projects/${project.id}/model-calls`,
      headers: bearer(owner.token),
    });
    expect(log.statusCode, log.body).toBe(200);
    const view = log.json() as LabModelLogView;
    expect(view.total.calls).toBe(2);
    expect(view.calls[1]!.request).toMatchObject({
      messages: [{ role: "user", content: "Find the invoice from Anna" }],
    });
    expect(view.calls[1]!.unreadable).toBe(false);
    expect(view.calls[1]!.costEur).toBeCloseTo(completion.usage.cost, 6);
    const stranger = await addUser(ctx.app, owner, "trainer");
    const refused = await ctx.app.inject({
      method: "GET",
      url: `/v1/lab-projects/${project.id}/model-calls`,
      headers: bearer(stranger.token),
    });
    expect(refused.statusCode).toBe(404);

    // Deleted with the project.
    await sql`delete from lab_projects where id = ${project.id}`;
    expect(await sql`select 1 from lab_model_calls where project_id = ${project.id}`).toHaveLength(0);
  });

  it("stops at the session's and the day's budget, the class's own, and at the limit per minute", async () => {
    const trainer = await signup(ctx.app);
    const learner = await addUser(ctx.app, trainer, "student");
    const sql = ctx.services.sql;
    const call = (token: string, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
      ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
    const klass = (
      await call(trainer.token, "POST", "/v1/classes", { name: `Office ${randomBytes(2).toString("hex")}` })
    ).json().class;
    await call(trainer.token, "POST", `/v1/classes/${klass.id}/members`, { userIds: [learner.user.id] });
    const task = (
      await call(trainer.token, "POST", `/v1/classes/${klass.id}/lab-tasks`, { title: "Inbox", language: "python" })
    ).json().task as LabTask;
    const copy = (await call(learner.token, "POST", `/v1/lab-tasks/${task.id}/project`)).json().project as LabProject;
    const project = { id: copy.id, tenantId: learner.user.tenantId };
    const node = await nodeNamed("gw-d");
    const session = await sessionOf(project, { userId: learner.user.id }, node.node.id);
    const spend = (sessionId: string, eur: number) => sql`
      insert into lab_model_calls (tenant_id, project_id, session_id, user_id, role, model, status, cost_eur, sealed)
      values (${project.tenantId}, ${project.id}, ${sessionId}, ${learner.user.id}, 'standard', 'm', 'ok', ${eur}, '{}')`;

    // The session's default limit, 0.50 €.
    await spend(session, 0.5);
    const over = await chat(node.token, session, ask("hi"));
    expect(over.statusCode).toBe(402);
    expect(over.json().error).toMatchObject({ code: "budget_session", type: "insufficient_quota" });

    // The class raises it; the learner's day (2 € by default) still holds.
    const set = await call(trainer.token, "PUT", `/v1/classes/${klass.id}/lab-settings`, { aiSessionEur: 5 });
    expect(set.json().settings).toEqual({ hoursPerLearner: null, aiSessionEur: 5, aiDayEur: null });
    expect((await chat(node.token, session, ask("hi"))).statusCode).toBe(200);
    const next = await sessionOf(project, { userId: learner.user.id }, node.node.id);
    await spend(session, 1.6);
    const day = await chat(node.token, next, ask("hi"));
    expect(day.statusCode).toBe(402);
    expect(day.json().error.code).toBe("budget_day");
    await call(trainer.token, "PUT", `/v1/classes/${klass.id}/lab-settings`, { aiDayEur: 50 });
    expect((await chat(node.token, next, ask("hi"))).statusCode).toBe(200);

    // The trainer reads the copy's log.
    const log = await call(trainer.token, "GET", `/v1/lab-projects/${project.id}/model-calls`);
    expect(log.statusCode, log.body).toBe(200);

    // 30 calls a minute per session.
    await ctx.services.redis.set(`lab:model:rpm:${next}:${Math.floor(Date.now() / 60_000)}`, "30", "EX", 120);
    const busy = await chat(node.token, next, ask("hi"));
    expect(busy.statusCode).toBe(429);
    expect(busy.json().error.code).toBe("rate_limited");
  });

  it("runs a platform account's project on the platform's AI, sealed with the platform's key", async () => {
    const email = `office-${randomBytes(4).toString("hex")}@learners.test`;
    const learner = await platformAccountSession(ctx, { email });
    const sql = ctx.services.sql;
    const [account] = await sql<{ id: string }[]>`select id from accounts where email = ${email} and tenant_id is null`;
    const [p] = await sql<{ id: string }[]>`
      insert into lab_projects (account_id, title, language) values (${account!.id}, 'Office', 'python') returning id`;
    const project = { id: p!.id, tenantId: null };
    const node = await nodeNamed("gw-e");
    const session = await sessionOf(project, { accountId: account!.id }, node.node.id);

    const res = await chat(node.token, session, ask("Plan my week"));
    expect(res.statusCode, res.body).toBe(200);
    const [usage] = await sql<{ provider: string; userId: string | null }[]>`
      select provider, user_id from ai_usage where feature = 'lab_workplace' order by id desc limit 1`;
    expect(usage).toMatchObject({ provider: "platform:fake", userId: null });
    const [row] = await sql<
      { sealed: { $lab?: string } }[]
    >`select sealed from lab_model_calls where project_id = ${project.id}`;
    expect(row!.sealed.$lab).toBe("v1");

    const log = await ctx.app.inject({
      method: "GET",
      url: `/v1/lab-projects/${project.id}/model-calls`,
      headers: bearer(learner.token),
    });
    expect(log.statusCode, log.body).toBe(200);
    expect((log.json() as LabModelLogView).calls[0]!.request).toMatchObject({
      messages: [{ role: "user", content: "Plan my week" }],
    });
  });
});

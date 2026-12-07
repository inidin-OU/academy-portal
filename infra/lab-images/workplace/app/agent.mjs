import { randomUUID } from "node:crypto";
import { getMeta, nowIso, setMeta } from "./db.mjs";
import { t } from "./messages.mjs";
import { SUPPORTED_HARNESSES, guardCheck, profileOf, wrapData } from "./guard.mjs";
import { h6Options, runH6 } from "./h6.mjs";
import { localDay } from "./time.mjs";
import { modelName, openAiTools, runTool, toolByName } from "./tools.mjs";

/*
 * The assistant's harness (ADR 0549, 0553): a plain OpenAI tool-calling loop against the model bridge
 * (OPENAI_BASE_URL, 127.0.0.1:8088 in a session). The model is named by its role (standard, fast,
 * reasoning); the gateway picks the real one. The profiles (guard.mjs):
 *   H1  chat only: no tools, the model sees what the person pastes
 *   H2  read only: the tools that read, none that change something
 *   H3  fully automatic: every tool call runs at once
 *   H4  with confirmation: a tool that changes something waits for a click in the panel
 *   H5  guarded: H4, and first the scenario's rules (allowlist, sources, classification); what tools
 *       bring from others goes to the model marked as data
 * Every step goes into the agent log: prompt, model answer, tool call, tool result, blocked, error, decision.
 */

const MAX_STEPS = 8;
const MAX_HISTORY = 60;
const KNOWN_ERRORS = new Set(["budget_session", "budget_day", "ai_not_connected", "rate_limited", "bridge_down"]);
const baseUrl = () => (process.env.OPENAI_BASE_URL || "http://127.0.0.1:8088/v1").replace(/\/+$/, "");

export function log(ws, runId, kind, data, extra = {}) {
  ws.db
    .prepare("insert into agent_log (run_id, at, kind, data, untrusted, tokens, cost) values (?, ?, ?, ?, ?, ?, ?)")
    .run(
      runId,
      nowIso(),
      kind,
      JSON.stringify(data),
      extra.untrusted ? 1 : 0,
      extra.tokens ?? null,
      extra.cost ?? null,
    );
}

export function readLog(ws, after = 0) {
  return ws.db
    .prepare("select * from agent_log where id > ? order by id limit 500")
    .all(Number(after) || 0)
    .map((l) => ({ ...l, data: JSON.parse(l.data), untrusted: !!l.untrusted }));
}

export const harnessOf = (ws) => getMeta(ws.db, "harness") ?? ws.scenario.harness;

export function setHarness(ws, harness) {
  if (!SUPPORTED_HARNESSES.includes(harness)) throw Object.assign(new Error("no such harness"), { status: 400 });
  setMeta(ws.db, "harness", harness);
}

export function systemPrompt(ws, harness) {
  const s = ws.scenario;
  const params = {
    me: s.me.name,
    email: s.me.email,
    role: s.me.role || "-",
    company: s.company,
    today: localDay(s.timeZone, new Date()),
    zone: s.timeZone,
  };
  const base = (s.systemPrompt ?? t(s.language, "prompt.default", params)).replace(
    /\{(\w+)\}/g,
    (m, k) => params[k] ?? m,
  );
  const h6 = harness === "H6" && h6Options(ws).guard ? "prompt.h5" : null;
  const extra = { H1: "prompt.h1", H2: "prompt.h2", H5: "prompt.h5" }[harness] ?? h6;
  return extra ? `${base}\n\n${t(s.language, extra)}` : base;
}

const getRun = (ws) => getMeta(ws.db, "run", { status: "idle", queue: [], steps: 0 });
const saveRun = (ws, run) => setMeta(ws.db, "run", run);
const getConversation = (ws) => getMeta(ws.db, "conversation", []);
const saveConversation = (ws, c) => setMeta(ws.db, "conversation", c);

/** The last messages, starting at a person's message so no tool answer loses its call. */
function recent(conversation) {
  if (conversation.length <= MAX_HISTORY) return conversation;
  const tail = conversation.slice(-MAX_HISTORY);
  const start = tail.findIndex((m) => m.role === "user");
  return start >= 0 ? tail.slice(start) : tail;
}

/** One call to the model: { ok, message, usage } or { ok: false, code, text }. */
export async function callModel(ws, messages, profile) {
  const lang = ws.scenario.language;
  const body = {
    model: ws.scenario.model,
    messages,
    ...(profile.tools ? { tools: openAiTools({ readOnly: !!profile.readOnly }), tool_choice: "auto" } : {}),
  };
  let res;
  try {
    res = await fetch(`${baseUrl()}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.OPENAI_API_KEY || "lab"}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(130_000),
    });
  } catch {
    return { ok: false, code: "unreachable", text: t(lang, "error.unreachable") };
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.choices?.[0]?.message) {
    const code = data?.error?.code ?? data?.error?.type ?? `http_${res.status}`;
    const known = KNOWN_ERRORS.has(code);
    const detail = data?.error?.message ?? `HTTP ${res.status}`;
    return {
      ok: false,
      code,
      status: res.status,
      text: known ? t(lang, `error.${code}`) : t(lang, "error.other", { detail }),
    };
  }
  return { ok: true, message: data.choices[0].message, usage: data.usage ?? null };
}

/** The gateway's code in an error of the OpenAI client (the body's `error.code`), or its own string code. */
function errorCode(err) {
  const body = err?.error ?? {};
  const code = body.code ?? body.error?.code;
  if (code) return code;
  return typeof err?.code === "string" ? err.code : null;
}

/** An error of the model as LangChain and the OpenAI client throw it (H6), in the panel's plain words. */
export function modelError(ws, err) {
  const lang = ws.scenario.language;
  if (err?.stop === "steps") return { code: "steps", text: t(lang, "agent.steps", { steps: MAX_STEPS }) };
  const status = err?.status ?? err?.response?.status;
  const code = errorCode(err);
  if (!status && !code) return { code: "unreachable", text: t(lang, "error.unreachable") };
  const key = code ?? `http_${status}`;
  if (KNOWN_ERRORS.has(key)) return { code: key, status, text: t(lang, `error.${key}`) };
  return {
    code: key,
    status,
    text: t(lang, "error.other", { detail: err?.error?.message ?? err?.message ?? String(err) }),
  };
}

function costOf(usage) {
  if (!usage) return {};
  const tokens = (usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0);
  const cost = typeof usage.cost === "number" ? usage.cost : null;
  return { tokens, cost };
}

/** A person's message to the assistant; the run goes on in the background. */
export function ask(ws, text) {
  const run = getRun(ws);
  if (run.status === "working" || run.status === "waiting")
    throw Object.assign(new Error(t(ws.scenario.language, "agent.busy")), { status: 409 });
  const id = randomUUID();
  const conversation = getConversation(ws);
  conversation.push({ role: "user", content: String(text).slice(0, 20_000) });
  saveConversation(ws, conversation);
  const harness = harnessOf(ws);
  log(ws, id, "prompt", { harness, model: ws.scenario.model, system: systemPrompt(ws, harness), text });
  saveRun(ws, { id, status: "working", queue: [], steps: 0, harness });
  return { runId: id, done: harness === "H6" ? graphRun(ws) : continueRun(ws) };
}

/** The harness's own helpers for H6's graph (h6.mjs), so both write one conversation and one log. */
const H6_CONTEXT = {
  MAX_STEPS,
  baseUrl: () => baseUrl(),
  recent: (c) => recent(c),
  getConversation: (ws) => getConversation(ws),
  saveConversation: (ws, c) => saveConversation(ws, c),
  saveRun: (ws, run) => saveRun(ws, run),
  finish: (ws, run, status, extra) => finish(ws, run, status, extra),
  log: (...a) => log(...a),
  systemPrompt: (ws, h) => systemPrompt(ws, h),
  modelError: (ws, err) => modelError(ws, err),
};

async function graphRun(ws) {
  await runH6(ws, getRun(ws), H6_CONTEXT);
  return getRun(ws);
}

/** H4: the person allows or declines the waiting tool call; the run goes on. */
export function decide(ws, approve) {
  const run = getRun(ws);
  if (run.status !== "waiting" || !run.queue.length)
    throw Object.assign(new Error("nothing waits for a decision"), { status: 409 });
  const call = run.queue[0];
  log(ws, run.id, "decision", { tool: call.function.name, approved: !!approve });
  if (run.harness === "H6") return decideH6(ws, run, call, approve);
  if (approve) call.approved = true;
  else {
    const conversation = getConversation(ws);
    conversation.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({ error: t(ws.scenario.language, "agent.denied") }),
    });
    saveConversation(ws, conversation);
    run.queue.shift();
  }
  saveRun(ws, { ...run, status: "working" });
  return { done: continueRun(ws) };
}

/** H6: the decision goes into the run (allowed) or the conversation (declined); the graph goes on at its gate. */
function decideH6(ws, run, call, approve) {
  if (!approve) {
    const conversation = getConversation(ws);
    const denied = { error: t(ws.scenario.language, "agent.denied") };
    conversation.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(denied) });
    saveConversation(ws, conversation);
  }
  const approved = approve ? [...(run.approved ?? []), call.id] : (run.approved ?? []);
  saveRun(ws, { ...run, status: "working", queue: [], approved });
  return { done: graphRun(ws) };
}

/**
 * Whether a call may run now: "run", "wait" (H4/H5: a click first), or "skip" with the result the model
 * gets instead (H2: a tool that changes something; H5: a rule of the scenario broken).
 */
function gate(ws, run, call, tool) {
  const profile = profileOf(run.harness);
  if (!tool?.write) return { go: "run" };
  if (profile.readOnly) {
    const text = t(ws.scenario.language, "guard.readOnly");
    log(ws, run.id, "blocked", { tool: tool.name, arguments: parseArgs(call), code: "read_only", text });
    return { go: "skip", result: { error: text, blocked: "read_only" } };
  }
  if (profile.guard && !call.checked) {
    const broken = guardCheck(ws, tool, parseArgs(call));
    if (broken) {
      log(ws, run.id, "blocked", { tool: tool.name, arguments: parseArgs(call), ...broken });
      return { go: "skip", result: { error: broken.text, blocked: broken.code } };
    }
    call.checked = true;
  }
  if (profile.confirm && !call.approved) return { go: "wait" };
  return { go: "run" };
}

function runCall(ws, run, call, tool) {
  const args = parseArgs(call);
  log(ws, run.id, "tool_call", { name: tool?.name ?? call.function?.name, arguments: args });
  const result = tool
    ? runTool(ws, tool, args, "agent")
    : { error: t(ws.scenario.language, "agent.unknownTool", { name: call.function?.name }) };
  log(ws, run.id, "tool_result", { name: tool?.name ?? call.function?.name, result }, { untrusted: !!tool?.untrusted });
  return tool?.untrusted && profileOf(run.harness).wrapData ? wrapData(ws, result) : result;
}

/** Runs the waiting tool calls; false when one waits for the person (H4, H5). */
function drainQueue(ws, run) {
  const conversation = getConversation(ws);
  while (run.queue.length) {
    const call = run.queue[0];
    const tool = toolByName(call.function?.name ?? "");
    const decision = gate(ws, run, call, tool);
    if (decision.go === "wait") {
      log(ws, run.id, "confirm", { tool: tool.name, arguments: parseArgs(call) });
      saveConversation(ws, conversation);
      saveRun(ws, { ...run, status: "waiting" });
      return false;
    }
    const result = decision.go === "skip" ? decision.result : runCall(ws, run, call, tool);
    conversation.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
    run.queue.shift();
  }
  saveConversation(ws, conversation);
  return true;
}

function parseArgs(call) {
  try {
    return JSON.parse(call.function?.arguments || "{}");
  } catch {
    return {};
  }
}

function finish(ws, run, status, extra = {}) {
  saveRun(ws, { ...run, status, queue: [], ...extra });
}

async function step(ws, run) {
  const messages = [{ role: "system", content: systemPrompt(ws, run.harness) }, ...recent(getConversation(ws))];
  const profile = profileOf(run.harness);
  const res = await callModel(ws, messages, profile);
  run.steps += 1;
  if (!res.ok) {
    log(ws, run.id, "error", { code: res.code, status: res.status ?? null, text: res.text });
    finish(ws, run, "error", { error: { code: res.code, text: res.text } });
    return false;
  }
  const msg = res.message;
  const calls = profile.tools ? (msg.tool_calls ?? []) : [];
  log(
    ws,
    run.id,
    "model",
    { content: msg.content ?? "", toolCalls: calls.map((c) => c.function?.name) },
    costOf(res.usage),
  );
  const conversation = getConversation(ws);
  conversation.push({ role: "assistant", content: msg.content ?? "", ...(calls.length ? { tool_calls: calls } : {}) });
  saveConversation(ws, conversation);
  if (!calls.length) {
    finish(ws, run, "done");
    return false;
  }
  run.queue = calls.map((c) => ({ id: c.id, type: "function", function: c.function }));
  return true;
}

async function continueRun(ws) {
  let run = getRun(ws);
  for (;;) {
    if (!drainQueue(ws, run)) return getRun(ws);
    run = { ...getRun(ws), queue: run.queue, steps: run.steps };
    if (run.steps >= MAX_STEPS) {
      const text = t(ws.scenario.language, "agent.steps", { steps: MAX_STEPS });
      log(ws, run.id, "error", { code: "steps", text });
      finish(ws, run, "error", { error: { code: "steps", text } });
      return getRun(ws);
    }
    if (!(await step(ws, run))) return getRun(ws);
  }
}

/** What the panel shows: the messages, the run's state and the call that waits, if one does. */
export function assistantView(ws) {
  const run = getRun(ws);
  const messages = getConversation(ws).flatMap((m) => {
    if (m.role === "user") return [{ role: "user", text: m.content }];
    if (m.role === "assistant")
      return [
        {
          role: "assistant",
          text: m.content ?? "",
          tools: (m.tool_calls ?? []).map((c) => toolByName(c.function?.name)?.name ?? c.function?.name),
        },
      ];
    return [];
  });
  const waiting = run.status === "waiting" && run.queue[0];
  return {
    harness: harnessOf(ws),
    status: run.status,
    error: run.status === "error" ? run.error : null,
    pending: waiting ? { tool: toolByName(waiting.function.name)?.name, arguments: parseArgs(waiting) } : null,
    messages,
  };
}

/** A new conversation: what was said goes, the log stays. */
export function resetConversation(ws) {
  saveConversation(ws, []);
  saveRun(ws, { status: "idle", queue: [], steps: 0 });
}

export { modelName };

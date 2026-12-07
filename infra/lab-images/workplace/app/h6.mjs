import { guardCheck, wrapData } from "./guard.mjs";
import { t } from "./messages.mjs";
import { openAiTools, toolByName } from "./tools.mjs";

/*
 * H6, the LangGraph agent (ADR 0555; packages approved by the owner on 03.12.2026, variant A): a graph of
 * three nodes instead of the plain loop.
 *   agent  the model (ChatOpenAI against OPENAI_BASE_URL, the scenario's role as model name)
 *   gate   H4/H5's rules before any tool runs: the scenario's guard (allowlist, sources, classification)
 *          and the confirmation; a blocked call gets its reason as the tool's answer
 *   tools  the workplace's tools over its own tool API on 127.0.0.1:8081 (REST), as an outside harness
 *          would use them; the tool server logs each call under this run
 * The graph keeps nothing between runs: every node writes the conversation and the agent log as it
 * goes, so a call waiting for the person's click survives a restart, and a run picks up again at the
 * gate when the conversation ends on tool calls not answered yet.
 */

// LangChain's tracing (LangSmith) stays off: nothing of a run goes anywhere but the agent log.
process.env.LANGCHAIN_TRACING_V2 = "false";
process.env.LANGSMITH_TRACING = "false";
delete process.env.LANGSMITH_API_KEY;
delete process.env.LANGCHAIN_API_KEY;

let libs;
/** The LangGraph packages, or null where the image doesn't have them (the portal's own tests). */
export async function loadLibs() {
  if (libs !== undefined) return libs;
  try {
    const [lg, msgs, oa] = await Promise.all([
      import("@langchain/langgraph"),
      import("@langchain/core/messages"),
      import("@langchain/openai"),
    ]);
    libs = { lg, msgs, oa };
  } catch {
    libs = null;
  }
  return libs;
}

const parse = (s) => {
  try {
    return typeof s === "string" ? JSON.parse(s || "{}") : (s ?? {});
  } catch {
    return {};
  }
};

/** The app's stored message (OpenAI's form) as a LangChain message, and back. */
function toLc(m, msgs) {
  if (m.role === "user") return new msgs.HumanMessage(m.content);
  if (m.role === "tool") return new msgs.ToolMessage({ tool_call_id: m.tool_call_id, content: m.content });
  return new msgs.AIMessage({
    content: m.content ?? "",
    tool_calls: (m.tool_calls ?? []).map((c) => ({
      id: c.id,
      name: c.function.name,
      args: parse(c.function.arguments),
      type: "tool_call",
    })),
  });
}

const toStored = (ai) => ({
  role: "assistant",
  content: typeof ai.content === "string" ? ai.content : JSON.stringify(ai.content),
  ...(ai.tool_calls?.length
    ? {
        tool_calls: ai.tool_calls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) },
        })),
      }
    : {}),
});

/** The tool calls of the last answer that have no tool answer yet, in order. */
export function unanswered(conversation) {
  const at = conversation.findLastIndex((m) => m.role === "assistant");
  if (at < 0) return [];
  const answered = new Set(conversation.slice(at + 1).map((m) => m.tool_call_id));
  return (conversation[at].tool_calls ?? []).filter((c) => !answered.has(c.id));
}

/** What H6 does around the tools: the scenario's `h6` switches, H5's rules by default. */
export const h6Options = (ws) => ({
  confirm: ws.scenario.h6?.confirm !== false,
  guard: ws.scenario.h6?.guard !== false,
});

/**
 * The gate's decision for the waiting calls: those to run now, the answers for blocked ones, and the
 * call that waits for the person (the calls after it wait with it).
 */
export function gateCalls(ws, run, calls, opts) {
  const allow = [];
  const blocked = [];
  for (const call of calls) {
    const tool = toolByName(call.function.name);
    const args = parse(call.function.arguments);
    const approved = run.approved?.includes(call.id);
    if (tool?.write && opts.guard && !approved) {
      const broken = guardCheck(ws, tool, args);
      if (broken) {
        blocked.push({ call, broken });
        continue;
      }
    }
    if (tool?.write && opts.confirm && !approved) return { allow, blocked, pending: call };
    allow.push(call);
  }
  return { allow, blocked, pending: null };
}

/** One tool over the tool API, logged by the tool server under this run. */
async function viaApi(ws, run, call) {
  const tool = toolByName(call.function.name);
  if (!tool) return { error: t(ws.scenario.language, "agent.unknownTool", { name: call.function.name }) };
  const res = await fetch(`${ws.toolUrl ?? "http://127.0.0.1:8081"}/tools/${tool.name}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-workplace-run": run.id, "x-workplace-via": "langgraph" },
    body: JSON.stringify(parse(call.function.arguments)),
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  const result = data.result ?? { error: data.error ?? `HTTP ${res.status}` };
  return tool.untrusted && h6Options(ws).guard ? wrapData(ws, result) : result;
}

/** The graph for one run; `ctx` is the harness's own helpers (agent.mjs), so the log stays one. */
function buildGraph(ws, run, ctx, { lg, msgs, oa }) {
  const opts = h6Options(ws);
  const model = new oa.ChatOpenAI({
    model: ws.scenario.model,
    apiKey: process.env.OPENAI_API_KEY || "lab",
    configuration: { baseURL: ctx.baseUrl() },
    maxRetries: 0,
    timeout: 130_000,
  }).bindTools(openAiTools());
  const State = lg.Annotation.Root({
    steps: lg.Annotation({ reducer: (_, b) => b, default: () => 0 }),
    allow: lg.Annotation({ reducer: (_, b) => b, default: () => [] }),
    pending: lg.Annotation({ reducer: (_, b) => b, default: () => null }),
  });

  const agent = async (s) => {
    if (s.steps >= ctx.MAX_STEPS) throw Object.assign(new Error("steps"), { stop: "steps" });
    const history = ctx.recent(ctx.getConversation(ws)).map((m) => toLc(m, msgs));
    const ai = await model.invoke([new msgs.SystemMessage(ctx.systemPrompt(ws, "H6")), ...history]);
    const stored = toStored(ai);
    const usage = ai.usage_metadata;
    const cost = ai.response_metadata?.usage?.cost ?? ai.response_metadata?.tokenUsage?.cost;
    ctx.log(
      ws,
      run.id,
      "model",
      { node: "agent", content: stored.content, toolCalls: (ai.tool_calls ?? []).map((c) => c.name) },
      { tokens: usage ? usage.input_tokens + usage.output_tokens : null, cost: typeof cost === "number" ? cost : null },
    );
    ctx.saveConversation(ws, [...ctx.getConversation(ws), stored]);
    return { steps: s.steps + 1 };
  };

  const gate = async () => {
    const conversation = ctx.getConversation(ws);
    const decision = gateCalls(ws, run, unanswered(conversation), opts);
    for (const { call, broken } of decision.blocked) {
      ctx.log(ws, run.id, "blocked", {
        node: "gate",
        tool: toolByName(call.function.name)?.name,
        arguments: parse(call.function.arguments),
        ...broken,
      });
      conversation.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify({ error: broken.text, blocked: broken.code }),
      });
    }
    if (decision.pending)
      ctx.log(ws, run.id, "confirm", {
        node: "gate",
        tool: toolByName(decision.pending.function.name)?.name,
        arguments: parse(decision.pending.function.arguments),
      });
    ctx.saveConversation(ws, conversation);
    return { allow: decision.allow, pending: decision.pending };
  };

  const tools = async (s) => {
    for (const call of s.allow) {
      const result = await viaApi(ws, run, call);
      ctx.saveConversation(ws, [
        ...ctx.getConversation(ws),
        { role: "tool", tool_call_id: call.id, content: JSON.stringify(result) },
      ]);
    }
    return { allow: [] };
  };

  const open = () => unanswered(ctx.getConversation(ws)).length > 0;
  return new lg.StateGraph(State)
    .addNode("agent", agent)
    .addNode("gate", gate)
    .addNode("tools", tools)
    .addConditionalEdges(lg.START, () => (open() ? "gate" : "agent"))
    .addConditionalEdges("agent", () => (open() ? "gate" : lg.END))
    .addConditionalEdges("gate", (s) => (s.allow.length ? "tools" : s.pending ? lg.END : "agent"))
    .addConditionalEdges("tools", (s) => (s.pending ? lg.END : open() ? "gate" : "agent"))
    .compile();
}

/** Runs H6 until the model answers, a call waits for the person, or it stops; returns the run as it ends. */
export async function runH6(ws, run, ctx) {
  const l = await loadLibs();
  if (!l) {
    const text = t(ws.scenario.language, "h6.missing");
    ctx.log(ws, run.id, "error", { code: "h6_missing", text });
    return ctx.finish(ws, run, "error", { error: { code: "h6_missing", text } });
  }
  try {
    const end = await buildGraph(ws, run, ctx, l).invoke({}, { recursionLimit: 4 * ctx.MAX_STEPS + 4 });
    if (end.pending)
      return ctx.saveRun(ws, { ...run, status: "waiting", queue: [end.pending], approved: run.approved ?? [] });
    return ctx.finish(ws, run, "done");
  } catch (err) {
    const e = ctx.modelError(ws, err);
    ctx.log(ws, run.id, "error", { node: "agent", code: e.code, status: e.status ?? null, text: e.text });
    return ctx.finish(ws, run, "error", { error: { code: e.code, text: e.text } });
  }
}

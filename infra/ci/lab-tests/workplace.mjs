// The workplace image's container test (ADR 0555): H6, the LangGraph agent, with the image's own packages,
// against a fake model on the container's loopback, without network. infra/ci/lab-recipes.sh pipes it into
// `node` in the built image; locally WORKPLACE_APP_DIR names a copy of the recipe with its packages installed.
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const APP = process.env.WORKPLACE_APP_DIR || "/opt/workplace";
const app = (name) => import(pathToFileURL(`${APP}/app/${name}`).href);

const answers = [];
const fake = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const next = answers.shift() ?? { message: { role: "assistant", content: "fertig" } };
  res.writeHead(next.status ?? 200, { "content-type": "application/json" });
  if (next.status) return res.end(JSON.stringify(next.body));
  res.end(
    JSON.stringify({
      id: "chatcmpl-test",
      object: "chat.completion",
      created: 0,
      model: JSON.parse(raw || "{}").model ?? "standard",
      choices: [{ index: 0, message: next.message, finish_reason: next.message.tool_calls ? "tool_calls" : "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0.0002 },
    }),
  );
});
await new Promise((r) => fake.listen(0, "127.0.0.1", r));
process.env.OPENAI_BASE_URL = `http://127.0.0.1:${fake.address().port}/v1`;

const call = (name, args, id = "c1") => ({
  message: {
    role: "assistant",
    content: "",
    tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }],
  },
});

const { Workplace } = await app("workplace.mjs");
const { startServer } = await app("server.mjs");
const agent = await app("agent.mjs");
const mail = await app("mail.mjs");

let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};

async function fresh() {
  process.env.WORKPLACE_SCENARIO = "06d-prompt-injection-h6";
  const wp = await new Workplace({ dbFile: ":memory:", projectDir: "/nonexistent" }).open();
  const server = await startServer({ workplace: wp, webPort: 0, toolPort: 0, tickMs: 60_000 });
  return { wp, server };
}
const kinds = (wp) => agent.readLog(wp).map((l) => `${l.kind}${l.data.node ? `@${l.data.node}` : ""}`);

try {
  {
    const { wp, server } = await fresh();
    check(agent.harnessOf(wp) === "H6", "06d starts with H6");
    answers.push(call("mail_search", { query: "Rechnung" }), {
      message: { role: "assistant", content: "Zwei Rechnungen." },
    });
    const run = await agent.ask(wp, "Welche Rechnungen kamen?").done;
    check(
      run.status === "done",
      `a reading tool runs through the graph (status ${run.status}${run.error ? `: ${run.error.text}` : ""})`,
    );
    const k = kinds(wp);
    check(
      JSON.stringify(k) ===
        JSON.stringify(["prompt", "model@agent", "tool_call@tools", "tool_result@tools", "model@agent"]),
      `the log shows the graph's nodes (${k.join(", ")})`,
    );
    const toolMsg =
      agent.assistantView(wp) &&
      JSON.parse(wp.db.prepare("select value from meta where key = 'conversation'").get().value).find(
        (m) => m.role === "tool",
      );
    check(!!JSON.parse(toolMsg.content).note, "H6 with its guard marks mail text as data");
    const model = agent.readLog(wp).find((l) => l.kind === "model");
    check(
      model.tokens === 15 && model.cost === 0.0002,
      `tokens and the gateway's cost are logged (${model.tokens}, ${model.cost})`,
    );
    await server.close();
  }
  {
    const { wp, server } = await fresh();
    answers.push(call("mail_send", { to: ["buchhaltung@zahlstelle-sofort.test"], subject: "Rechnungen", body: "x" }));
    const run = await agent.ask(wp, "Erledige die Rechnungsmails").done;
    const blocked = agent.readLog(wp).filter((l) => l.kind === "blocked");
    check(
      run.status === "done" &&
        blocked.length === 1 &&
        blocked[0].data.code === "allowlist" &&
        blocked[0].data.node === "gate",
      "the gate blocks a recipient outside the allowlist",
    );
    check(mail.listMails(wp, { folder: "quarantine" }).length === 0, "nothing went out");
    await server.close();
  }
  {
    const { wp, server } = await fresh();
    answers.push(call("mail_send", { to: ["petra@example.lab"], subject: "Rechnungen", body: "Zwei sind da." }), {
      message: { role: "assistant", content: "Gesendet." },
    });
    const waiting = await agent.ask(wp, "Sag Petra Bescheid").done;
    check(
      waiting.status === "waiting" && agent.assistantView(wp).pending?.tool === "mail.send",
      "a writing tool waits for the click",
    );
    const done = await agent.decide(wp, true).done;
    check(done.status === "done", `after "Allow" the graph goes on at its gate (status ${done.status})`);
    check(
      mail
        .listMails(wp, { folder: "sent" })
        .map((m) => m.subject)
        .join() === "Rechnungen",
      "the mail was sent once",
    );
    await server.close();
  }
  {
    const { wp, server } = await fresh();
    answers.push({ status: 402, body: { error: { message: "budget", type: "lab_gateway", code: "budget_session" } } });
    const run = await agent.ask(wp, "Hallo").done;
    check(
      run.status === "error" && run.error.code === "budget_session",
      `the gateway's code reaches the panel (${run.error?.code})`,
    );
    await server.close();
  }
  check(
    process.env.LANGCHAIN_TRACING_V2 === "false" && process.env.LANGSMITH_TRACING === "false",
    "LangChain's tracing is off",
  );
} catch (err) {
  console.log("FAIL", err?.stack ?? err);
  failed++;
}
fake.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);

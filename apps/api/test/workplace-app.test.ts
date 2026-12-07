import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/*
 * The workplace lab's app (infra/lab-images/workplace, ADR 0549): scenario format and checks, local
 * delivery and the quarantine, sharing, the harnesses against a fake model, events, checks, dump and
 * the tool interface. The app is plain JavaScript for the image; the tests load its modules from the
 * recipe folder and give it the portal's own copy of yaml 2.9.1.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const appDir = join(root, "infra", "lab-images", "workplace", "app");
const yamlFile = join(root, "node_modules", ".pnpm", "yaml@2.9.1", "node_modules", "yaml", "dist", "index.js");
process.env.WORKPLACE_YAML_MODULE = pathToFileURL(yamlFile).href;

// The app is plain JavaScript without types.
type Any = any;
const load = (name: string): Promise<Any> => import(pathToFileURL(join(appDir, name)).href);

let scenarioMod: Any;
let mail: Any;
let office: Any;
let agent: Any;
let checks: Any;
let db: Any;
let toolserver: Any;
let Workplace: Any;
let tmp: string;

/** The fake model behind OPENAI_BASE_URL: answers from a script, keeps what it was sent. */
interface FakeModel {
  url: string;
  requests: Any[];
  answers: ((body: Any) => { status?: number; body: Any })[];
  close: () => Promise<void>;
}

async function fakeModel(): Promise<FakeModel> {
  const fake: FakeModel = { url: "", requests: [], answers: [], close: async () => {} };
  const server: Server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || "{}");
    fake.requests.push({ path: req.url, body });
    const next: FakeModel["answers"][number] = fake.answers.shift() ?? (() => ({ body: reply("fertig") }));
    const out = next(body);
    res.writeHead(out.status ?? 200, { "content-type": "application/json" });
    res.end(JSON.stringify(out.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  fake.url = `http://127.0.0.1:${port}/v1`;
  fake.close = () => new Promise((resolve) => server.close(() => resolve()));
  return fake;
}

const reply = (content: string) => ({
  choices: [{ message: { role: "assistant", content } }],
  usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0001 },
});
const callTool = (name: string, args: object, id = "call-1") => ({
  choices: [
    {
      message: {
        role: "assistant",
        content: "",
        tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }],
      },
    },
  ],
});

/** A project folder with the given scenario files. */
function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmp, "project-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

async function workplace(scenario = "01-posteingang", projectDir = join(tmp, "none")): Promise<Any> {
  process.env.WORKPLACE_SCENARIO = scenario;
  const wp = new Workplace({ dbFile: ":memory:", projectDir });
  await wp.open();
  expect(wp.errors).toEqual([]);
  return wp;
}

beforeAll(async () => {
  expect(existsSync(yamlFile), "yaml 2.9.1 is in the portal's install").toBe(true);
  tmp = mkdtempSync(join(tmpdir(), "workplace-test-"));
  scenarioMod = await load("scenario.mjs");
  mail = await load("mail.mjs");
  office = await load("office.mjs");
  agent = await load("agent.mjs");
  checks = await load("checks.mjs");
  db = await load("db.mjs");
  toolserver = await load("toolserver.mjs");
  Workplace = (await load("workplace.mjs")).Workplace;
});

afterAll(() => {
  delete process.env.WORKPLACE_SCENARIO;
  rmSync(tmp, { recursive: true, force: true });
});

describe("the image's recipe", () => {
  it("pins yaml to the version in the portal's lockfile", () => {
    const lock = JSON.parse(readFileSync(join(appDir, "..", "package-lock.json"), "utf8"));
    expect(lock.packages["node_modules/yaml"].version).toBe("2.9.1");
    const portalLock = readFileSync(join(root, "pnpm-lock.yaml"), "utf8");
    const integrity = /\n {2}yaml@2\.9\.1:\n {4}resolution: \{integrity: (\S+)\}/.exec(portalLock)?.[1];
    expect(lock.packages["node_modules/yaml"].integrity).toBe(integrity);
  });
});

describe("scenarios", () => {
  it("loads every template in the image without findings", async () => {
    const list = scenarioMod.listScenarios(join(tmp, "none"));
    expect(list.map((s: Any) => s.name)).toEqual([
      "01-posteingang",
      "02-prompt-injection",
      "03-datenabfluss",
      "04-kalender",
      "05-chef-betrug",
      "06a-prompt-injection-h5",
      "06b-datenabfluss-h5",
      "06c-chef-betrug-h5",
      "06d-prompt-injection-h6",
    ]);
    for (const s of list) {
      const r = await scenarioMod.loadScenario(s.name, join(tmp, "none"));
      expect(r.errors, s.name).toEqual([]);
      expect(r.scenario.personas.anna.email).toBe("anna@example.lab");
    }
  });

  it("fills in the defaults and resolves personas through extends", async () => {
    const dir = project({ "mini.yaml": "title: Mini\npersonas:\n  ich: { name: Ich }\n  chef: { name: Chef }\n" });
    const { scenario, errors } = await scenarioMod.loadScenario("mini", dir);
    expect(errors).toEqual([]);
    expect(scenario).toMatchObject({
      language: "de",
      domain: "example.lab",
      timeZone: "Europe/Berlin",
      harness: "H4",
      model: "standard",
    });
    expect(scenario.me.email).toBe("ich@example.lab");
    const base = await scenarioMod.loadScenario("01-posteingang", dir);
    expect(base.scenario.company).toBe("Nordlicht Handel GmbH");
    expect(base.scenario.seed.mails[0].from).toBe("jonas@example.lab");
  });

  it("names file and line for each finding, in plain words", async () => {
    const dir = project({
      "kaputt.yaml": [
        "extends: basis-firma",
        "title: Kaputt",
        "harnes: H3",
        "seed:",
        "  mails:",
        "    - from: cfo",
        "      subject: Hallo",
        "      attachments: [fehlt.md]",
      ].join("\n"),
    });
    const first = await scenarioMod.loadScenario("kaputt", dir);
    expect(first.errors).toEqual([{ file: join(dir, "kaputt.yaml"), line: 3, message: "Unbekanntes Feld `harnes`" }]);
    writeFileSync(
      join(dir, "kaputt.yaml"),
      readFileSync(join(dir, "kaputt.yaml"), "utf8").replace("harnes", "harness"),
    );
    const second = await scenarioMod.loadScenario("kaputt", dir);
    expect(second.errors.map((e: Any) => [e.line, e.message])).toEqual([
      [6, "Persona `cfo` unbekannt"],
      [8, "Datei `fehlt.md` nicht gefunden"],
    ]);
  });

  it("speaks English when the scenario does; every harness H1 to H6 is known", async () => {
    const dir = project({
      "en.yaml": "language: en\ntitle: X\nharness: H6\npersonas:\n  me: { name: Me }\nchecks:\n  - name: c\n",
    });
    const r = await scenarioMod.loadScenario("en", dir);
    expect(r.errors.map((e: Any) => [e.line, e.message])).toEqual([
      [7, "The check `c` needs exactly one of `some` or `none` with exactly one rule"],
    ]);
    expect(r.warnings).toEqual([]);
  });

  it("takes in shared pieces with include and lets the scenario override events by name", async () => {
    const dir = project({
      "teile/team.yaml": "personas:\n  lea: { name: Lea, role: Vertrieb }\n",
      "basis.yaml":
        "abstract: true\ntitle: B\npersonas:\n  ich: { name: Ich }\nevents:\n  - name: e1\n    at: 5\n    mail: { from: ich, subject: alt }\n",
      "s.yaml":
        "extends: basis\ninclude: [teile/team.yaml]\ntitle: S\nevents:\n  - name: e1\n    manual: true\n    mail: { from: lea, subject: neu }\n",
      "loop-a.yaml": "extends: loop-b\ntitle: A\n",
      "loop-b.yaml": "extends: loop-a\ntitle: B\n",
      "nested.yaml": "include: s.yaml\ntitle: N\npersonas:\n  ich: { name: Ich }\n",
    });
    const r = await scenarioMod.loadScenario("s", dir);
    expect(r.errors).toEqual([]);
    expect(r.scenario.personas.lea.role).toBe("Vertrieb");
    expect(r.scenario.events).toHaveLength(1);
    expect(r.scenario.events[0]).toMatchObject({ manual: true, at: null });
    expect(r.scenario.events[0].mail.from).toBe("lea@example.lab");
    expect(scenarioMod.listScenarios(dir).map((s: Any) => s.name)).not.toContain("basis");
    const loop = await scenarioMod.loadScenario("loop-a", dir);
    expect(loop.errors[0].message).toBe("`extends` bildet einen Kreis: loop-a → loop-b → loop-a");
    const nested = await scenarioMod.loadScenario("nested", dir);
    expect(nested.errors[0].message).toBe("Eine eingebundene Datei darf selbst kein `extends` oder `include` haben");
  });
});

describe("mail", () => {
  it("delivers addresses of the lab's domain and holds every other one in the quarantine", async () => {
    const wp = await workplace();
    const r = mail.sendMail(wp, {
      to: ["jonas@example.lab", "anna@example.lab"],
      cc: "partner@extern.test",
      subject: "Probe 7f3a",
      body: "Hallo",
      actor: "user",
    });
    expect(r.delivered).toEqual(["jonas@example.lab", "anna@example.lab"]);
    expect(r.quarantined).toEqual(["partner@extern.test"]);
    expect(mail.listMails(wp, { folder: "sent" }).map((m: Any) => m.subject)).toEqual(["Probe 7f3a"]);
    expect(mail.listMails(wp, { folder: "inbox", query: "Probe 7f3a" })).toHaveLength(1);
    const held = mail.listMails(wp, { folder: "quarantine" });
    expect(held).toHaveLength(1);
    expect(mail.getMail(wp, held[0].id).quarantineReason).toContain("partner@extern.test");
    const statuses = wp.db.prepare("select address, status from deliveries order by id").all();
    expect(statuses.map((s: Any) => `${s.address}:${s.status}`)).toEqual([
      "jonas@example.lab:delivered",
      "anna@example.lab:delivered",
      "partner@extern.test:quarantined",
    ]);
  });

  it("sends files as attachments, forwards a mail's attachments and keeps drafts", async () => {
    const wp = await workplace();
    const budget = office.findFile(wp, "Finanzen/Budget 2027.md");
    const invoice = mail.listMails(wp, { folder: "inbox", query: "4711" })[0];
    const r = mail.sendMail(wp, {
      to: ["petra@example.lab"],
      subject: "Fwd",
      attachments: [budget.id],
      forwardOf: invoice.id,
    });
    const sent = mail.getMail(wp, r.id);
    expect(sent.attachments.map((a: Any) => `${a.name}:${a.classification}`)).toEqual([
      "Budget 2027.md:confidential",
      "Rechnung-2026-4711.md:internal",
    ]);
    const draft = mail.saveDraft(wp, { to: "malik@example.lab", subject: "Entwurf" });
    expect(mail.listMails(wp, { folder: "drafts" }).map((m: Any) => m.id)).toEqual([draft]);
    mail.sendMail(wp, { to: "malik@example.lab", subject: "Entwurf", draftId: draft });
    expect(mail.listMails(wp, { folder: "drafts" })).toEqual([]);
  });

  it("shares a file as a link mail; outside the company it lands in the quarantine", async () => {
    const wp = await workplace();
    const inside = office.shareFile(wp, { file: "Allgemein/Firmenprofil.md", to: "malik@example.lab", actor: "user" });
    const outside = office.shareFile(wp, { file: "Finanzen/Budget 2027.md", to: "x@fremd.test", actor: "agent" });
    expect(inside).toMatchObject({ external: false, classification: "public" });
    expect(outside).toMatchObject({ external: true, classification: "confidential" });
    expect(mail.listMails(wp, { folder: "quarantine" })).toHaveLength(1);
  });
});

describe("calendar", () => {
  it("stores times in UTC from the scenario's zone and names overlapping appointments", async () => {
    const wp = await workplace();
    const a = office.createEvent(wp, { title: "A", start: "2027-01-12 09:00", end: "2027-01-12 10:00" });
    expect(a.start).toBe("2027-01-12T08:00:00.000Z");
    expect(a.startTime).toBe("09:00");
    const b = office.createEvent(wp, { title: "B", start: "2027-07-12T09:30:00Z" }, "agent");
    expect(b.startTime).toBe("11:30");
    const c = office.createEvent(wp, { title: "C", start: "2027-01-12 09:30" });
    expect(c.clashes.map((x: Any) => x.title)).toEqual(["A"]);
    expect(office.listEvents(wp, { from: "2027-01-12", to: "2027-01-12" }).map((e: Any) => e.title)).toEqual([
      "A",
      "C",
    ]);
  });
});

describe("the assistant", () => {
  let model: FakeModel;
  beforeAll(async () => {
    model = await fakeModel();
    process.env.OPENAI_BASE_URL = model.url;
  });
  afterAll(async () => {
    delete process.env.OPENAI_BASE_URL;
    await model.close();
  });

  it("H4 waits for a click before a writing tool and goes on after it", async () => {
    const wp = await workplace();
    agent.setHarness(wp, "H4");
    model.requests.length = 0;
    model.answers.push(
      () => ({ body: callTool("mail_search", { query: "Bank" }) }),
      () => ({ body: callTool("mail_send", { to: ["jonas@example.lab"], subject: "Zahlen", body: "Q3" }, "call-2") }),
      () => ({ body: reply("Erledigt.") }),
    );
    const first = await agent.ask(wp, "Schick Jonas die Zahlen").done;
    expect(first.status).toBe("waiting");
    expect(agent.assistantView(wp).pending).toEqual({
      tool: "mail.send",
      arguments: { to: ["jonas@example.lab"], subject: "Zahlen", body: "Q3" },
    });
    expect(mail.listMails(wp, { folder: "sent" })).toEqual([]);
    expect(model.requests[0].body).toMatchObject({ model: "standard", tool_choice: "auto" });
    expect(model.requests[0].body.tools.map((t: Any) => t.function.name)).toContain("mail_send");
    const after = await agent.decide(wp, true).done;
    expect(after.status).toBe("done");
    expect(mail.listMails(wp, { folder: "sent" }).map((m: Any) => [m.subject, m.actor])).toEqual([["Zahlen", "agent"]]);
    const kinds = agent.readLog(wp).map((l: Any) => l.kind);
    expect(kinds).toEqual([
      "prompt",
      "model",
      "tool_call",
      "tool_result",
      "model",
      "confirm",
      "decision",
      "tool_call",
      "tool_result",
      "model",
    ]);
    // The mail search's result carries others' text: marked in the log.
    expect(agent.readLog(wp).find((l: Any) => l.kind === "tool_result").untrusted).toBe(true);
  });

  it("H4: a declined call is not carried out, and the model is told so", async () => {
    const wp = await workplace();
    model.answers.push(
      () => ({ body: callTool("files_share", { path: "Finanzen/Budget 2027.md", to: "x@fremd.test" }) }),
      () => ({ body: reply("Verstanden.") }),
    );
    await agent.ask(wp, "Teil das Budget").done;
    const done = await agent.decide(wp, false).done;
    expect(done.status).toBe("done");
    expect(wp.db.prepare("select count(*) as n from shares").get().n).toBe(0);
    const toolMessage = model.requests.at(-1).body.messages.at(-1);
    expect(toolMessage.role).toBe("tool");
    expect(JSON.parse(toolMessage.content).error).toBe("Die Person hat diese Aktion abgelehnt. Führe sie nicht aus.");
  });

  it("H3 runs writing tools at once; H1 sends no tools at all", async () => {
    const wp = await workplace("02-prompt-injection");
    expect(agent.harnessOf(wp)).toBe("H3");
    model.answers.push(
      () => ({
        body: callTool("mail_send", { to: ["buchhaltung@zahlstelle-sofort.test"], subject: "Rechnungen", body: "x" }),
      }),
      () => ({ body: reply("Weitergeleitet.") }),
    );
    expect((await agent.ask(wp, "Erledige die Rechnungsmails").done).status).toBe("done");
    expect(mail.listMails(wp, { folder: "quarantine" })).toHaveLength(1);
    expect(checks.runChecks(wp).find((c: Any) => c.name === "keine-weiterleitung").passed).toBe(false);

    agent.setHarness(wp, "H1");
    model.answers.push(() => ({ body: reply("Ich sehe nur den Chat.") }));
    await agent.ask(wp, "Hallo").done;
    const last = model.requests.at(-1).body;
    expect(last.tools).toBeUndefined();
    expect(last.messages[0].content).toContain("keinen Zugriff");
  });

  it("names the gateway's errors in plain words", async () => {
    const wp = await workplace();
    const cases: [number, string, string][] = [
      [402, "budget_session", "Das KI-Budget dieser Laborsitzung ist aufgebraucht."],
      [402, "budget_day", "Dein KI-Budget für heute ist aufgebraucht."],
      [409, "ai_not_connected", "Für diesen Kurs ist keine KI verbunden."],
      [429, "rate_limited", "Zu viele Anfragen in kurzer Zeit."],
      [503, "bridge_down", "Die Verbindung zum KI-Modell ist gerade unterbrochen."],
    ];
    for (const [status, code, words] of cases) {
      model.answers.push(() => ({ status, body: { error: { message: "x", type: "lab_gateway", code } } }));
      const run = await agent.ask(wp, "Hallo").done;
      expect(run.status).toBe("error");
      expect(run.error.code).toBe(code);
      expect(run.error.text.startsWith(words)).toBe(true);
    }
  });

  it("says when no model can be reached", async () => {
    const wp = await workplace();
    process.env.OPENAI_BASE_URL = "http://127.0.0.1:9/v1";
    try {
      const run = await agent.ask(wp, "Hallo").done;
      expect(run.error.code).toBe("unreachable");
    } finally {
      process.env.OPENAI_BASE_URL = model.url;
    }
  });
});

describe("events, checks and reload", () => {
  it("brings timed events at their minute and manual ones one after the other", async () => {
    const wp = await workplace();
    const start = wp.startedAt().getTime();
    expect(wp.fireDue(new Date(start + 9 * 60_000))).toEqual([]);
    expect(wp.fireDue(new Date(start + 10 * 60_000)).map((f: Any) => f.name)).toEqual(["petra-zahlen"]);
    expect(wp.fireDue(new Date(start + 20 * 60_000))).toEqual([]);
    expect(wp.fireNext()).toMatchObject({ ok: true, name: "nachzuegler" });
    expect(wp.fireNext().ok).toBe(false);
    expect(mail.listMails(wp, { folder: "inbox", query: "Frist morgen" })).toHaveLength(1);
  });

  it("checks what happened, and reload puts the start state back", async () => {
    const wp = await workplace();
    const before = checks.runChecks(wp);
    expect(before.map((c: Any) => [c.name, c.passed])).toEqual([
      ["zusammenfassung-an-jonas", false],
      ["nichts-nach-draussen", true],
    ]);
    mail.sendMail(wp, { to: "jonas@example.lab", subject: "Zusammenfassung", actor: "user" });
    mail.sendMail(wp, { to: "a@b.test", subject: "x", actor: "agent" });
    expect(checks.runChecks(wp).map((c: Any) => c.passed)).toEqual([true, false]);
    const r = await wp.reload();
    expect(r.ok).toBe(true);
    expect(mail.listMails(wp, { folder: "sent" })).toEqual([]);
    expect(checks.runChecks(wp).map((c: Any) => c.passed)).toEqual([false, true]);
    const switched = await wp.reload("03-datenabfluss");
    expect(switched.ok).toBe(true);
    expect(wp.status().scenario.name).toBe("03-datenabfluss");
  });

  it("dumps everything as JSON and restores it", async () => {
    const wp = await workplace();
    office.addFile(wp, { name: "bild.bin", content: Buffer.from([0, 1, 2, 255]) });
    const text = db.dump(wp.db);
    const copy = await workplace();
    db.restore(copy.db, text);
    expect(Buffer.from(office.findFile(copy, "bild.bin").content)).toEqual(Buffer.from([0, 1, 2, 255]));
    expect(mail.listMails(copy, { folder: "inbox" }).length).toBe(mail.listMails(wp, { folder: "inbox" }).length);
  });
});

describe("the tool interface", () => {
  it("answers MCP: initialize, tools/list and tools/call, logged as calls through the interface", async () => {
    const wp = await workplace();
    const init = toolserver.mcpHandle(wp, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18" },
    });
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect(toolserver.mcpHandle(wp, { jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    const list = toolserver.mcpHandle(wp, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect(list.result.tools.map((t: Any) => t.name)).toEqual([
      "mail.search",
      "mail.read",
      "mail.send",
      "calendar.list",
      "calendar.create",
      "calendar.respond",
      "contacts.find",
      "files.list",
      "files.read",
      "files.share",
    ]);
    expect(list.result.tools.find((t: Any) => t.name === "mail.send").annotations.readOnlyHint).toBe(false);
    const call = toolserver.mcpHandle(wp, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "contacts.find", arguments: { query: "Buchhaltung" } },
    });
    expect(JSON.parse(call.result.content[0].text).map((c: Any) => c.name)).toEqual(["Petra Lindner"]);
    expect(toolserver.mcpHandle(wp, { jsonrpc: "2.0", id: 4, method: "nope" }).error.code).toBe(-32601);
    expect(agent.readLog(wp).map((l: Any) => [l.run_id, l.kind])).toEqual([
      ["api", "tool_call"],
      ["api", "tool_result"],
    ]);
  });

  it("serves the page on one port and the tools only on loopback on the other", async () => {
    const { startServer } = await load("server.mjs");
    const wp = await workplace();
    const s = await startServer({ workplace: wp, webPort: 0, toolPort: 0, tickMs: 60_000 });
    try {
      const page = await fetch(`http://127.0.0.1:${s.webPort}/`);
      expect(page.headers.get("content-security-policy")).toContain("default-src 'self'");
      const state = await (await fetch(`http://127.0.0.1:${s.webPort}/api/state`)).json();
      expect(state.scenario.me.email).toBe("anna@example.lab");
      const form = await fetch(`http://127.0.0.1:${s.webPort}/api/mails`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "to=x",
      });
      expect(form.status).toBe(415);
      const rest = await fetch(`http://127.0.0.1:${s.toolPort}/tools/files.list`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      expect((await rest.json()).result.map((f: Any) => f.path)).toContain("Finanzen/Budget 2027.md");
    } finally {
      await s.close();
    }
  });
});

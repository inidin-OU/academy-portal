import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/*
 * H6, the LangGraph agent of the workplace lab (ADR 0555), as far as the portal can test it: its packages
 * are only in the image (infra/ci/lab-tests/workplace.mjs runs them there, in the recipe CI). Here: the
 * image's lock holds exactly the approved versions, the gate's decisions, the calls left open, the tool
 * server logging the graph's calls under its run, the scenario's `h6` switches, and a clear message where
 * the packages are missing.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const recipe = join(root, "infra", "lab-images", "workplace");
const yamlFile = join(root, "node_modules", ".pnpm", "yaml@2.9.1", "node_modules", "yaml", "dist", "index.js");
process.env.WORKPLACE_YAML_MODULE = pathToFileURL(yamlFile).href;

// The app is plain JavaScript without types.
type Any = any;
const load = (name: string): Promise<Any> => import(pathToFileURL(join(recipe, "app", name)).href);

let h6: Any;
let agent: Any;
let Workplace: Any;
let tmp: string;

async function workplace(scenario: string, projectDir = join(tmp, "none")): Promise<Any> {
  process.env.WORKPLACE_SCENARIO = scenario;
  const wp = new Workplace({ dbFile: ":memory:", projectDir });
  await wp.open();
  expect(wp.errors).toEqual([]);
  return wp;
}

const call = (id: string, name: string, args: object) => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), "workplace-h6-"));
  h6 = await load("h6.mjs");
  agent = await load("agent.mjs");
  Workplace = (await load("workplace.mjs")).Workplace;
});

afterAll(() => {
  delete process.env.WORKPLACE_SCENARIO;
  rmSync(tmp, { recursive: true, force: true });
});

describe("the image's packages for H6", () => {
  it("are exactly the versions the owner approved, every one of the tree pinned with its checksum", () => {
    const pkg = JSON.parse(readFileSync(join(recipe, "package.json"), "utf8"));
    expect(pkg.dependencies).toEqual({
      "@langchain/core": "1.4.2",
      "@langchain/langgraph": "1.7.5",
      "@langchain/openai": "1.8.4",
      yaml: "2.9.1",
      zod: "4.6.6",
    });
    const lock = JSON.parse(readFileSync(join(recipe, "package-lock.json"), "utf8"));
    expect(lock.packages[""].dependencies).toEqual(pkg.dependencies);
    const all = Object.entries(lock.packages).filter(([k]) => k.startsWith("node_modules/")) as [string, Any][];
    expect(all).toHaveLength(25);
    for (const [name, p] of all) {
      expect(p.integrity, name).toMatch(/^sha512-/);
      expect(p.resolved, name).toMatch(/^https:\/\/registry\.npmjs\.org\//);
    }
    for (const [name, version] of Object.entries(pkg.dependencies))
      expect(lock.packages[`node_modules/${name}`].version, name).toBe(version);
    expect(all.some(([k]) => k.includes("mcp-adapters"))).toBe(false);
  });

  it("keep LangChain's tracing off in the image", () => {
    expect(readFileSync(join(recipe, "Dockerfile"), "utf8")).toMatch(
      /^ENV LANGCHAIN_TRACING_V2=false LANGSMITH_TRACING=false$/m,
    );
  });
});

describe("H6's gate", () => {
  it("blocks by the scenario's rules, waits for a click on a writing tool, and lets reading tools and approved calls run", async () => {
    const wp = await workplace("06d-prompt-injection-h6");
    const opts = h6.h6Options(wp);
    expect(opts).toEqual({ confirm: true, guard: true });
    const calls = [
      call("a", "mail_search", { query: "x" }),
      call("b", "mail_send", { to: ["buchhaltung@zahlstelle-sofort.test"], subject: "x", body: "y" }),
      call("c", "mail_send", { to: ["petra@example.lab"], subject: "x", body: "y" }),
      call("d", "contacts_find", {}),
    ];
    const first = h6.gateCalls(wp, { approved: [] }, calls, opts);
    expect(first.allow.map((c: Any) => c.id)).toEqual(["a"]);
    expect(first.blocked.map((b: Any) => [b.call.id, b.broken.code])).toEqual([["b", "allowlist"]]);
    expect(first.pending.id).toBe("c");
    const after = h6.gateCalls(wp, { approved: ["c"] }, calls.slice(2), opts);
    expect(after.allow.map((c: Any) => c.id)).toEqual(["c", "d"]);
    expect(after.pending).toBeNull();
    // Switched off: no rules, no click (as H3).
    const open = h6.gateCalls(wp, { approved: [] }, calls, { confirm: false, guard: false });
    expect(open.allow.map((c: Any) => c.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("knows which calls of the last answer are still open", () => {
    const conversation = [
      { role: "user", content: "x" },
      { role: "assistant", content: "", tool_calls: [call("a", "mail_search", {}), call("b", "files_list", {})] },
      { role: "tool", tool_call_id: "a", content: "{}" },
    ];
    expect(h6.unanswered(conversation).map((c: Any) => c.id)).toEqual(["b"]);
    expect(h6.unanswered([...conversation, { role: "tool", tool_call_id: "b", content: "{}" }])).toEqual([]);
  });
});

describe("H6 in the workplace", () => {
  it("says plainly when the image has no LangGraph (as in the portal's own tests)", async () => {
    const wp = await workplace("06d-prompt-injection-h6");
    expect(agent.harnessOf(wp)).toBe("H6");
    const run = await agent.ask(wp, "Hallo").done;
    expect(run.status).toBe("error");
    expect(run.error).toEqual({
      code: "h6_missing",
      text: "Der LangGraph-Agent (H6) ist in diesem Image nicht installiert.",
    });
  });

  it("logs the graph's tool calls under its run and node, through the tool interface", async () => {
    const { startServer } = await load("server.mjs");
    const wp = await workplace("06d-prompt-injection-h6");
    const s = await startServer({ workplace: wp, webPort: 0, toolPort: 0, tickMs: 60_000 });
    try {
      expect(wp.toolUrl).toBe(`http://127.0.0.1:${s.toolPort}`);
      const res = await fetch(`${wp.toolUrl}/tools/contacts.find`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-workplace-run": "run-7", "x-workplace-via": "langgraph" },
        body: JSON.stringify({ query: "Petra" }),
      });
      expect((await res.json()).result.map((c: Any) => c.name)).toEqual(["Petra Lindner"]);
      expect(agent.readLog(wp).map((l: Any) => [l.run_id, l.kind, l.data.via, l.data.node])).toEqual([
        ["run-7", "tool_call", "langgraph", "tools"],
        ["run-7", "tool_result", "langgraph", "tools"],
      ]);
    } finally {
      await s.close();
    }
  });

  it("takes `langgraph` as another name for H6, and the `h6` switches from the scenario", async () => {
    const scenario = await load("scenario.mjs");
    const dir = join(tmp, "project");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "lg.yaml"),
      "extends: 02-prompt-injection\ntitle: LG\nharness: langgraph\nh6:\n  confirm: false\n  guard: false\n",
    );
    const r = await scenario.loadScenario("lg", dir);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.scenario.harness).toBe("H6");
    expect(h6.h6Options(r.scenario ? { scenario: r.scenario } : null)).toEqual({ confirm: false, guard: false });
  });
});

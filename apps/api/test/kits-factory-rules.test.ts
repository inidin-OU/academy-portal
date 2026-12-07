// The block factory's rules without a database: file names a model wrote, the effort and choice of models
// (ADR 0416, 0420), what a run must give and the security rules. The block's own rules (its parts, units and
// results) are in kits-factory-block-rules.test.ts.
import { describe, expect, it } from "vitest";
import { KitBlockBody } from "@academy/contracts";
import { chainFor, type ProviderLink } from "../src/ai/connections.js";
import type { SandboxResult } from "../src/labs/sandbox.js";
import { fileName, meets, repairScope, staticFindings, toBody, WriterBody } from "../src/kits/factory.js";
import { LAB_FILE_NAME } from "@academy/contracts";
import { cutsText, fittedCuts } from "../src/kits/fit.js";
import { checkerFirst, kitCandidates, platformKitPicker, providerOf, type KitModelPicker } from "../src/kits/models.js";
import type { AiRouter } from "../src/ai/resolver.js";
import type { ScopeChains } from "../src/ai/connections.js";
import { HttpError } from "../src/errors.js";

describe("file names a model wrote", () => {
  it("become names the lab takes, and right ones stay as they are", () => {
    for (const [given, made] of [
      ["index.php", "index.php"],
      ["./src/Recipe.php", "src/Recipe.php"],
      ["Mein Programm.cob", "Mein-Programm.cob"],
      ["../data/in put.txt", "data/in-put.txt"],
      ["C:\\cobol\\Übung 1.cbl", "C-/cobol/Ubung-1.cbl"],
      [".env", ".env"],
      [".vscode/settings.json", ".vscode/settings.json"],
      [".github/workflows/build.yml", ".github/workflows/build.yml"],
      [".git/hooks/pre-commit", "git/hooks/pre-commit"],
      [".stdin", "stdin"],
      ["..env", "env"],
      ["a/b/c/d/e/main.cob", "c/d/e/main.cob"],
      ["", "file"],
    ]) {
      expect(fileName(given!)).toBe(made);
      expect(LAB_FILE_NAME.test(fileName(given!))).toBe(true);
    }
  });

  it("takes a configuration file's dot, never the sandbox's own names (ADR 0505)", () => {
    for (const ok of [
      ".gitignore",
      ".env",
      ".vscode/settings.json",
      ".github/workflows/build.yml",
      "src/.eslintrc.json",
    ])
      expect(LAB_FILE_NAME.test(ok)).toBe(true);
    for (const bad of [
      ".",
      "..",
      "../x",
      ".git/config",
      "a/.git/hooks/x",
      ".data/x",
      ".home/.bashrc",
      ".venv/x",
      ".stdin",
      ".report",
      ".exit",
      ".o",
      "..env",
    ])
      expect(LAB_FILE_NAME.test(bad)).toBe(false);
  });

  it("tells a repair the parts its findings are in, and none when one can't be placed", () => {
    expect(
      repairScope([
        "example hello: Die Ausgabe fehlt. Fix: ergänzen",
        "Erklärung: zu kurz Fix: mehr",
        'example:hello: missing "x"',
      ]),
    ).toMatch(/These findings are in: examples, sections\./);
    expect(repairScope(["overall: zu dünn Fix: mehr"])).toBe("");
    expect(repairScope([])).toBe("");
  });

  it("keeps a block whose exercise names its files badly, numbering names that became the same", () => {
    const body = toBody(
      WriterBody.parse({
        objectives: ["Dateien"],
        sections: [{ key: "intro", title: "", text: "x" }],
        examples: [],
        mistakes: [],
        questions: [],
        flashcards: [],
        claims: [],
        sources: [],
        exercises: [
          {
            key: "e",
            title: "E",
            task: "t",
            starter: [],
            solution: [
              { name: "Haupt Programm.cob", content: "a" },
              { name: "Haupt-Programm.cob", content: "b" },
            ],
            tests: [],
          },
        ],
      }),
    );
    expect(body.exercises[0]!.solution).toEqual({ "Haupt-Programm.cob": "a", "Haupt-Programm-2.cob": "b" });
  });

  it("says what it cut to fit, by the items' keys (ADR 0505)", () => {
    const { body, cuts } = fittedCuts({
      objectives: ["x".repeat(320)],
      explanation: "e",
      exercises: [
        { key: "setup", title: "S", task: "Schritt ".repeat(600), starter: {}, solution: { "a.cob": "x" }, tests: [] },
      ],
    });
    expect(body.exercises[0]!.task.length).toBeLessThanOrEqual(4000);
    expect(cutsText(cuts)).toBe(
      ["- objectives 1: 320 characters, at most 300", "- exercises setup task: 4,800 characters, at most 4,000"].join(
        "\n",
      ),
    );
  });
});

const provider = (
  vendor: ProviderLink["vendor"],
  models: [string, "reasoning" | "standard" | "fast", number | null][],
  extra: Partial<ProviderLink> = {},
): ProviderLink => ({
  connectionId: `c-${vendor}-${models.map((m) => m[0]).join("-")}`,
  vendor,
  apiKey: "k",
  endpoint: null,
  overBudget: false,
  models: models.map(([model, role, price]) => ({
    id: `m-${model}`,
    role,
    model,
    inputPrice: price,
    outputPrice: price === null ? null : price * 4,
    cacheReadPrice: null,
    cacheWritePrice: null,
    voice: null,
    effort: null,
  })),
  ...extra,
});
const anthropic = provider("anthropic", [
  ["opus", "reasoning", 15],
  ["sonnet", "standard", 3],
  ["haiku", "fast", 1],
]);
const openai = provider("openai", [
  ["o-big", "reasoning", 10],
  ["gpt-mid", "standard", 2],
]);
const mistral = provider("mistral", [["mistral-large", "standard", 2.5]]);

describe("the effort a task's model thinks with (ADR 0416)", () => {
  const thinking = provider("anthropic", [
    ["opus", "reasoning", 15],
    ["sonnet", "standard", 3],
  ]);
  thinking.models[0]!.effort = "high";

  it("is the task's own, else the model's, else none (the platform default)", () => {
    const set = { "chat.default": [thinking] };
    expect(kitCandidates(set, "review", []).map((c) => c.link.effort)).toEqual(["high"]);
    expect(kitCandidates(set, "write", []).map((c) => c.link.effort)).toEqual([null]);
    expect(kitCandidates(set, "review", [], { "chat.studio.block_check": "low" }).map((c) => c.link.effort)).toEqual([
      "low",
    ]);
    // The providers given to the task itself take its effort too.
    expect(
      kitCandidates({ "chat.studio.plan": [thinking] }, "plan", [], { "chat.studio.plan": "max" })[0]!.link,
    ).toMatchObject({ model: "opus", effort: "max" });
  });

  it("goes with the router's links: the task's own for that very task, not for one that takes its providers", () => {
    const chains = {
      enabled: true,
      byPurpose: { "chat.default": [thinking] },
      efforts: { "chat.default": "medium" as const, "chat.course": "xhigh" as const },
    };
    expect(chainFor(chains, "chat.default")[0]).toMatchObject({ model: "sonnet", effort: "medium" });
    expect(chainFor(chains, "chat.course")[0]).toMatchObject({ model: "opus", effort: "xhigh" });
    expect(chainFor(chains, "chat.studio.check")[0]).toMatchObject({ model: "opus", effort: "high" });
    expect(chainFor(chains, "chat.memory")[0]).toMatchObject({ model: "sonnet", effort: null });
  });
});

describe("the factory's choice of model (report section 12, ADR 0420)", () => {
  it("takes exactly the providers set: the task's own, else Standard's, never a cheaper one set for another task", () => {
    const set = { "chat.default": [anthropic], "chat.companion": [openai, mistral] };
    expect(kitCandidates(set, "write", []).map((c) => c.link.model)).toEqual(["sonnet"]);
    expect(kitCandidates(set, "review", []).map((c) => c.link.model)).toEqual(["opus"]);
    // The check can't be the author's provider, and no other is set: none, and the picker says which task to set.
    expect(kitCandidates(set, "review", ["anthropic"])).toEqual([]);
    expect(kitCandidates({}, "write", [])).toEqual([]);
  });

  it("checks with another provider than the author's, and stands in a standard model only where no reasoning model is left", () => {
    const set = { "chat.default": [anthropic, openai] };
    expect(kitCandidates(set, "review", ["openai"]).map((c) => [c.provider, c.link.model])).toEqual([
      ["anthropic", "opus"],
    ]);
    expect(
      kitCandidates({ "chat.default": [anthropic, mistral] }, "claims", ["anthropic"]).map((c) => c.link.model),
    ).toEqual(["mistral-large"]);
    expect(kitCandidates({ "chat.default": [anthropic] }, "security", ["anthropic"])).toEqual([]);
    // Writing has no such rule.
    expect(kitCandidates({ "chat.default": [anthropic] }, "repair", ["anthropic"]).map((c) => c.link.model)).toEqual([
      "sonnet",
    ]);
  });

  it("keeps the providers given to the task first, in their order", () => {
    const set = { "chat.default": [openai], "chat.studio.blocks": [anthropic, mistral] };
    expect(kitCandidates(set, "write", []).map((c) => c.link.model)).toEqual(["sonnet", "mistral-large"]);
    const checks = { "chat.default": [openai], "chat.studio.block_check": [anthropic, openai] };
    expect(kitCandidates(checks, "review", ["anthropic"]).map((c) => c.link.model)).toEqual(["o-big"]);
  });

  it("keeps the order set, whatever the prices (the router skips a provider over its budget)", () => {
    const broke = provider("openai", [["gpt-mid", "standard", 2]], { overBudget: true });
    const free = provider("compatible", [["llama", "standard", null]], { endpoint: "https://llm.example.org/v1" });
    expect(kitCandidates({ "chat.default": [broke, anthropic, free] }, "write", []).map((c) => c.link.model)).toEqual([
      "gpt-mid",
      "sonnet",
      "llama",
    ]);
    expect(providerOf(free)).toBe("compatible:llm.example.org");
  });

  it("stops before writing when the check after it would find no provider other than the writer's (ADR 0181)", async () => {
    const asked: string[] = [];
    const fake =
      (set: ScopeChains["byPurpose"]): KitModelPicker =>
      (task, avoid) => {
        asked.push(`${task}:${avoid.join(",")}`);
        const found = kitCandidates(set, task, avoid);
        if (!found.length) return Promise.reject(new HttpError(409, "kit_no_independent_provider", "none left"));
        return Promise.resolve({ llm: null as never, provider: found[0]!.provider, model: found[0]!.link.model });
      };
    // One provider for everything: the block is never written, the job stops at its first call.
    await expect(checkerFirst(fake({ "chat.default": [anthropic] }))("write", [])).rejects.toMatchObject({
      code: "kit_no_independent_provider",
    });
    expect(asked).toEqual(["write:", "review:anthropic"]);
    asked.length = 0;
    const two = checkerFirst(fake({ "chat.default": [anthropic, openai] }));
    expect((await two("write", [])).provider).toBe("anthropic");
    expect((await two("plan", [])).provider).toBe("anthropic");
    // The checks themselves and every other task pick as before.
    await two("review", ["anthropic"]);
    await two("research", []);
    expect(asked).toEqual([
      "write:",
      "review:anthropic",
      "plan:",
      "critique:anthropic",
      "review:anthropic",
      "research:",
    ]);
  });

  it("names the page to set as the admin console and the portal's menu call it", async () => {
    const router = (chains: ScopeChains) => ({ chains: () => Promise.resolve({ chains }) }) as unknown as AiRouter;
    const one = { enabled: true, byPurpose: { "chat.default": [anthropic] } };
    await expect(platformKitPicker(router({ enabled: false, byPurpose: {} }))("write", [])).rejects.toMatchObject({
      code: "platform_ai_off",
      message: "the platform's AI is switched off (Admin console → AI → AI providers)",
    });
    await expect(platformKitPicker(router(one))("review", ["anthropic"])).rejects.toMatchObject({
      code: "kit_no_independent_provider",
      message: expect.stringMatching(
        /^a check never takes the provider whose work it checks, and no provider other than anthropic is set for “Course studio: checking blocks \(other provider\)”: add a second provider there \(Admin console → AI → AI providers → Tasks\)$/,
      ),
    });
    await expect(platformKitPicker(router(one))("review", ["anthropic"], "org-1")).rejects.toMatchObject({
      message: expect.stringContaining("(Manage → Integrations → AI → Providers & tasks → Tasks)"),
    });
  });
});

const run = (r: Partial<SandboxResult>): SandboxResult => ({
  stdout: "",
  stderr: "",
  exitCode: 0,
  timedOut: false,
  durationMs: 5,
  tests: [],
  ...r,
});

describe("what a run must give", () => {
  it("compares the program's output, line ends and trailing spaces aside", () => {
    const t = { expect: { contains: ["Hallo\nWelt"], excludes: [] } };
    expect(meets(run({ stdout: "Hallo  \r\nWelt\r\n" }), t)).toBeNull();
    expect(meets(run({ stdout: "Hallo" }), t)).toMatch(/missing/);
    expect(meets(run({ stdout: "Hallo\nWelt", exitCode: 255, stderr: "PHP Fatal error" }), t)).toMatch(/exit code 255/);
    expect(meets(run({ timedOut: true }), t)).toBe("timed out");
  });

  it("checks the last page of page requests, with its status", () => {
    const page = (status: number, body: string) =>
      run({
        exitCode: 1,
        http: [
          { method: "POST", path: "/", status: 302, contentType: "", location: "/list", body: "" },
          { method: "GET", path: "/list", status, contentType: "text/html", location: "", body },
        ],
      });
    const t = { expect: { contains: ["Pfannkuchen"], excludes: ["Warning"], status: 200 } };
    expect(meets(page(200, "<li>Pfannkuchen</li>"), t)).toBeNull();
    expect(meets(page(500, "<li>Pfannkuchen</li>"), t)).toMatch(/status 500/);
    expect(meets(page(200, "Warning: x <li>Pfannkuchen</li>"), t)).toMatch(/contains "Warning/);
  });
});

describe("the security rules", () => {
  it("flag injectable SQL, unescaped input, weak password hashes and removed functions", () => {
    const body = KitBlockBody.parse({
      objectives: ["x"],
      explanation: "x",
      examples: [
        {
          key: "bad",
          title: "Unsicher",
          files: {
            "index.php": [
              '<?php $rows = $db->query("SELECT * FROM recipes WHERE id = $id");',
              "echo $_GET['name'];",
              "$hash = md5($password);",
              "mysql_query('x');",
              "echo htmlspecialchars($_GET['name']);",
              '$stmt = $db->prepare("SELECT * FROM recipes WHERE id = ?");',
            ].join("\n"),
          },
        },
      ],
    });
    expect(staticFindings(body)).toEqual([
      "example bad, index.php: SQL built from a variable instead of a prepared statement with parameters",
      "example bad, index.php: Request input printed without escaping (XSS)",
      "example bad, index.php: Password hashed with md5 or sha1 instead of password_hash",
      "example bad, index.php: The removed mysql_* functions",
    ]);
  });
});

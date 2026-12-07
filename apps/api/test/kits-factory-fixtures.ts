import { withTestKitBudget } from "./public-fixtures.js";
// The block factory tests' shared fixtures (ADR 0181, 0420, 0505): a PHP topic's key, a PHP "sandbox", a block
// as the writer gives it, scripted models, and a factory on the test app. kits-factory*.test.ts are one topic in
// two files (each builds its own app and topic).
import { randomBytes } from "node:crypto";
import type { KitJobView, LabLanguage } from "@academy/contracts";
import { KitFactory, type WriterBody } from "../src/kits/factory.js";
import { scriptedLlm, type ScriptedAnswers } from "./scripted-llm.js";
import type { KitModelPicker } from "../src/kits/models.js";
import type { Sandbox, SandboxRequest } from "../src/labs/sandbox.js";
import { bearer, type TestContext } from "./helpers.js";

/** The topic's key, one per worker: topic keys are unique per organisation, and each file signs up its own. */
export const key = `php-factory-${randomBytes(3).toString("hex")}`;

/** A PHP "sandbox": prints what the entry file echoes in single quotes. */
export const sandbox: Sandbox & { runs: SandboxRequest[] } = {
  runs: [],
  languages: () => Promise.resolve(["php"] as LabLanguage[]),
  execute(req) {
    this.runs.push(req);
    const out = [...req.code.matchAll(/echo '([^']*)'/g)].map((m) => m[1]).join("");
    return Promise.resolve({ stdout: out, stderr: "", exitCode: 0, timedOut: false, durationMs: 3, tests: [] });
  },
};

/** The PHP manual's page the blocks cite. */
export const PAGE = "https://www.php.net/manual/de/language.variables.basics.php";
/** A block as the writer gives it: an explanation citing PAGE and an exercise with its code and output. */
export const block = (code: string, expected: string): WriterBody => ({
  objectives: ["Variablen anlegen und ausgeben"],
  sections: [{ key: "intro", title: "", text: "Eine Variable beginnt in PHP mit $. Sie bekommt ihren Typ vom Wert." }],
  examples: [{ key: "hello", title: "Hallo", files: [{ name: "index.php", content: code }], expected }],
  exercises: [
    {
      key: "greet",
      title: "Gruß",
      task: "Gib „Hallo Welt“ aus.",
      starter: [{ name: "index.php", content: "<?php\n" }],
      solution: [{ name: "index.php", content: "<?php echo 'Hallo Welt';" }],
      tests: [{ key: "out", title: "Ausgabe", contains: ["Hallo Welt"] }],
    },
  ],
  mistakes: [],
  questions: [],
  flashcards: [],
  claims: [{ key: "dollar", sentence: "Variablen beginnen in PHP mit $.", kind: "api", sourceUrl: PAGE }],
  sources: [{ url: PAGE, title: "PHP-Handbuch: Variablen", license: "CC BY 3.0" }],
});

/** The writer (anthropic) and the checkers (openai), with the provider the factory asked to avoid. */
export function picker(answers: ScriptedAnswers) {
  const avoided: string[][] = [];
  const pick: KitModelPicker = (task, avoid) => {
    const checker = task === "review" || task === "claims" || task === "security";
    if (checker) avoided.push(avoid);
    const provider = checker ? "openai" : "anthropic";
    return Promise.resolve({ llm: scriptedLlm(answers, `${provider}-model`), provider, model: `${provider}-model` });
  };
  return { pick, avoided };
}

/**
 * One test file's factory fixtures: requests as the file's trainer, a factory with the given model picker on
 * the file's app, and running a job until it stops. `ctx` and `token` give the app and trainer once made.
 */
export function kitFactoryFixtures(ctx: () => TestContext, token: () => string) {
  const api = (method: "GET" | "POST", url: string, payload?: object) =>
    ctx().app.inject({
      method,
      url,
      headers: bearer(token()),
      ...(payload ? { payload: withTestKitBudget(method, url, payload) } : {}),
    });

  const factory = (pick: KitModelPicker) =>
    new KitFactory({
      sql: ctx().services.sql,
      pick,
      sandbox,
      read: (url) =>
        Promise.resolve(
          url === PAGE
            ? {
                title: "Variablen",
                trust: "official",
                license: "cc_by",
                text: "Variablen werden in PHP durch ein Dollar-Zeichen gefolgt vom Namen dargestellt.",
              }
            : null,
        ),
      search: null,
      log: { error: () => {} },
    });

  async function drain(f: KitFactory, jobId: string): Promise<KitJobView> {
    for (let i = 0; i < 50; i++) {
      const job = (await api("GET", `/v1/admin/kits/jobs/${jobId}`)).json().job as KitJobView;
      if (!["queued", "running"].includes(job.status)) return job;
      await f.processNext();
    }
    throw new Error("the job didn't finish");
  }
  return { api, factory, drain };
}

import { describe, expect, it } from "vitest";
import type { KitPlanDidactics } from "@academy/contracts";
import { blockBrief, environmentLabel, labProblems } from "../src/kits/planner.js";
import { PLATFORM_OFFERS } from "../src/kits/offers.js";

/** The design's lab choices against the lab's catalogue and test adapters (ADR 0183, 0185). */

type Block = KitPlanDidactics["blocks"][number];
const block = (key: string, kind: Block["practice"]["kind"], checks: Block["practice"]["checks"]): Block => ({
  key,
  approach: "worked example",
  practice: { kind, task: "do it", checks },
  quizQuestions: 0,
  diagrams: [],
  images: [],
  video: false,
  research: [],
});
const design = (over: Partial<KitPlanDidactics>): KitPlanDidactics => ({
  blocks: [],
  modules: [],
  finalExam: { questions: 10, practical: "", minutes: 30 },
  environment: { base: "php-8.4", blocks: ["mariadb", "composer", "phpunit", "git"], why: "project with a database" },
  milestones: [],
  localEnvironment: null,
  rationale: "",
  ...over,
});

describe("lab choices in a course design", () => {
  it("offers the catalogue's bases and building blocks", () => {
    expect(PLATFORM_OFFERS).toContain("php-8.4 (PHP 8.4)");
    expect(PLATFORM_OFFERS).toMatch(/mariadb \(MariaDB, service/);
    expect(PLATFORM_OFFERS).toContain("e2e");
  });

  it("takes a PHP course with concept runs, a session and milestones", () => {
    const d = design({
      blocks: [
        block("echo", "lab-run", ["io"]),
        block("forms", "lab-web", ["http"]),
        block("pdo", "lab-session", ["unit", "static"]),
        block("theory", "quiz", []),
      ],
      milestones: [{ key: "m1", checks: ["unit", "http"], keepsData: true }],
    });
    expect(labProblems(d, ["m1"], "php")).toEqual([]);
  });

  it("names what the lab can't do", () => {
    const d = design({
      environment: { base: "php-8.4", blocks: ["pytest", "mongodb", "mariadb"], why: "" },
      blocks: [
        block("echo", "lab-run", ["unit"]),
        block("ui", "lab-session", ["e2e"]),
        block("pdo", "lab-session", []),
        block("tests", "project-step", ["unit"]),
      ],
      milestones: [
        { key: "m1", checks: [], keepsData: false },
        { key: "mx", checks: ["io"], keepsData: false },
      ],
    });
    const problems = labProblems(d, ["m1", "m2"], "python");
    expect(problems).toEqual(
      expect.arrayContaining([
        "the building block pytest does not work with php-8.4",
        "the lab environment's building block mongodb is not in the catalogue",
        "the environment php-8.4 runs php, the topic is practised in python",
        "block echo: a single run (lab-run) is checked by its output (io)",
        "block echo: unit checks run in a session (lab-session or project-step), not in a single run",
        "block ui: browser checks (e2e) are not offered yet; use http, unit or static",
        "block pdo is practised in the lab (lab-session) without an automatic check",
        "block tests: unit checks need a test framework in the environment (the building block phpunit)",
        "milestone m1 has no automatic check",
        "milestone m2 has no check design",
        "the check design names the unknown milestone mx",
        "milestone checkpoints keep a commit and a tag: the environment needs the building block git",
      ]),
    );
  });

  it("asks for an environment when blocks use the lab, and none for a course without code", () => {
    expect(labProblems(design({ environment: null, blocks: [block("echo", "lab-run", ["io"])] }), [])).toEqual([
      "1 block(s) are practised in the lab, but the design names no lab environment",
    ]);
    expect(
      labProblems(
        design({
          environment: null,
          blocks: [block("case", "written", [])],
          milestones: [{ key: "m1", checks: [], keepsData: false }],
        }),
        ["m1"],
      ),
    ).toEqual([]);
  });

  it("puts the checks and the environment into a lab block's brief", () => {
    const env = environmentLabel(design({}).environment);
    expect(env).toBe("php-8.4 + mariadb + composer + phpunit + git");
    const brief = blockBrief(["PDO"], block("pdo", "lab-session", ["unit", "static"]), "de", env);
    expect(brief).toContain("Automatisch geprüft durch: unit, static");
    expect(brief).toContain("Laborumgebung: php-8.4 + mariadb + composer + phpunit + git");
    expect(blockBrief(["Fall"], block("case", "written", []), "de", env)).not.toContain("Laborumgebung");
  });

  // ── The learner's own environment (ADR 0221) ──

  const local = {
    labCannot: "Windows Server mit Active Directory läuft im Labor nicht",
    services: [{ name: "dc", image: "example/samba-ad-dc:4.19", purpose: "Domänencontroller" }],
    requirements: "Docker, 8 GB RAM",
    setupBlock: "setup",
  };

  it("takes the learner's own environment only with what the lab can't, its services, a setup block and no lab checks", () => {
    expect(labProblems(design({ environment: null, blocks: [block("gpo", "local-lab", [])] }), [])).toEqual([
      "1 block(s) are practised in the learner's own environment (local-lab), but the design names none",
    ]);
    expect(
      labProblems(
        design({
          environment: null,
          localEnvironment: local,
          blocks: [block("setup", "local-lab", []), block("gpo", "local-lab", [])],
        }),
        [],
      ),
    ).toEqual([]);
    expect(
      labProblems(
        design({
          environment: null,
          localEnvironment: {
            ...local,
            labCannot: " ",
            services: [{ name: "dc", image: "example/samba-ad-dc", purpose: "" }],
            setupBlock: "nirgends",
          },
          blocks: [block("gpo", "local-lab", ["io"])],
        }),
        [],
      ),
    ).toEqual([
      "the own environment must say what neither lab can run: it is only for what the lab can't do",
      "the own environment's service dc: name its image with a tag (example/samba-ad-dc)",
      "the own environment's setup block nirgends has no didactic design",
      "block gpo is practised in the learner's own environment: the lab doesn't check it, the task says what counts as done",
    ]);
    expect(
      labProblems(design({ environment: null, localEnvironment: local, blocks: [block("setup", "written", [])] }), []),
    ).toEqual(["the design names an own environment for the learner, but no block is practised in it"]);
    expect(PLATFORM_OFFERS).toContain("local-lab");
  });

  it("puts the own environment into its blocks' briefs, and the setup into the setup block's", () => {
    const setup = blockBrief(["Docker"], block("setup", "local-lab", []), "de", null, local);
    expect(setup).toContain(
      "Eigene Umgebung (Docker Compose, offline): dc (example/samba-ad-dc:4.19): Domänencontroller. Docker, 8 GB RAM",
    );
    expect(setup).toContain("Richtet die eigene Umgebung ein: docker-compose.yml");
    const use = blockBrief(["GPO"], block("gpo", "local-lab", []), "de", null, local);
    expect(use).toContain("Eigene Umgebung (Docker Compose, offline)");
    expect(use).not.toContain("Richtet die eigene Umgebung ein");
    expect(blockBrief(["Fall"], block("case", "written", []), "de", null, local)).not.toContain("Eigene Umgebung");
  });
});

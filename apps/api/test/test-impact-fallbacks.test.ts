// How the test impact selection treats everything beyond source-code changes: the toolchain, migrations, test helpers
// and fixtures, files read at run time, a map it can't trust (ADR 0531), and the route check before a push (ADR 0539).
// The map and its rules for source changes are in test-impact.test.ts.
import { describe, expect, it } from "vitest";
import {
  buildMap,
  misses,
  select,
  TREE_TESTS,
  // @ts-expect-error a plain ES module of the repository's scripts, without types
} from "../../../scripts/test-impact.mjs";
import {
  distrust,
  freshnessWarning,
  MAP_REF,
  mapProblem,
  readMap,
  TRIAL_REF,
  // @ts-expect-error a repository script without TypeScript declarations
} from "../../../scripts/test-impact-store.mjs";
// @ts-expect-error the same
import { apiReaders, setupRoots } from "../../../scripts/test-impact-users.mjs";
// @ts-expect-error the same
import { CHANGE_ROUTE_TESTS, routeChange } from "../../../scripts/test-impact-routes.mjs";
// @ts-expect-error the same
import { migrationObjects } from "../../../scripts/test-impact-narrow.mjs";

const BASELINE = "apps/api/test/impact-baseline.test.ts";
const records = [
  {
    test: BASELINE,
    ran: {
      "apps/api/src/app.ts": ["buildApp@10", "@0"],
      "apps/api/src/badges/routes.ts": ["badgeRoutes@5"],
      "apps/api/src/operator/operator.ts": ["load@0"],
    },
  },
  {
    test: "apps/api/test/badges.test.ts",
    ran: {
      "apps/api/src/app.ts": ["buildApp@10", "@400"],
      "apps/api/src/badges/routes.ts": ["badgeRoutes@5", "@90"],
      "apps/api/src/badges/award.ts": ["award@3"],
    },
  },
  {
    test: "apps/api/test/access.test.ts",
    ran: { "apps/api/src/app.ts": ["@400"], "apps/api/src/badges/routes.ts": ["badgeRoutes@5"] },
  },
];

describe("choosing the test files", () => {
  // Many other test files, so a selection stays a small share of them.
  const map = buildMap(records, "abc");
  // Enough other files that the tests reading repository files (REPO_FILE_TESTS) stay well under the share that runs everything.
  map.tests.push(...Array.from({ length: 120 }, (_, i) => `apps/api/test/other-${i}.test.ts`));
  const sources: Record<string, string> = {
    "apps/api/src/badges/routes.ts":
      "export async function badgeRoutes(app) {\n  app.get('/x', async () => {\n    return 1;\n  });\n}\nexport const LIMIT = 3;\n",
    "apps/api/src/badges/award.ts":
      'import { LIMIT } from "./routes.js";\nexport function award() {\n  return LIMIT;\n}\n',
    "apps/api/src/app.ts":
      "export async function buildApp() {\n  return 1;\n}\nexport function onRequest() {\n  return 2;\n}\n",
    "apps/api/src/operator/operator.ts": "export function load() {\n  return 1;\n}\n",
    "apps/api/src/coupons/routes.ts":
      "export async function couponRoutes(app) {\n  app.get('/v1/coupons', async () => 1);\n}\n",
    "apps/api/migrations/0500_new.sql": "create table n (id int);",
    "apps/api/migrations/0501_drop.sql": "drop table n;",
  };
  const run = (changes: { status: string; file: string }[], lines: Record<string, string> = {}) =>
    select({
      map,
      changes,
      diffOf: (f: string) => lines[f] ?? "@@ -1 +1 @@",
      read: (f: string) => sources[f] ?? "",
      sourceFiles: Object.keys(sources),
    });

  it("runs everything for the toolchain, the CI and changing migrations, not for adding ones", () => {
    for (const file of [
      "pnpm-lock.yaml",
      "apps/api/package.json",
      ".gitea/workflows/ci.yml",
      "apps/api/vitest.config.ts",
    ]) {
      expect(run([{ status: "M", file }]).mode).toBe("all");
    }
    expect(run([{ status: "A", file: "apps/api/migrations/0501_drop.sql" }]).mode).toBe("all");
    expect(run([{ status: "M", file: "apps/api/migrations/0500_new.sql" }]).mode).toBe("all");
    // operator.test.ts reads every file under apps/, migrations too.
    expect(run([{ status: "A", file: "apps/api/migrations/0500_new.sql" }])).toMatchObject({
      mode: "some",
      tests: [...TREE_TESTS].sort(),
    });
  });

  it("runs, for a migration that changes what is there, the tests that name what it touches (ADR 0539)", () => {
    const files: Record<string, string> = {
      // The map's test files, so it knows most of the branch's (ADR 0531).
      ...Object.fromEntries(map.tests.map((t: string) => [t, ""])),
      ...sources,
      "apps/api/migrations/0502_badges.sql":
        "-- deploy: contract\nalter table badges drop column legacy;\ncreate or replace function award_badge() returns int as $$ select 1 $$ language sql;",
      "apps/api/test/badge-rules.test.ts": "await sql`select * from badges`;",
      "apps/api/test/other-1.test.ts": "nothing here",
      "apps/api/src/badges/store.ts": "export const q = sql`select award_badge()`;",
    };
    const r = select({
      // The map knows badge-rules.test.ts, so it is chosen for naming what the migration touches, not as unknown.
      map: {
        ...map,
        tests: [...map.tests, "apps/api/test/badge-rules.test.ts"],
        sources: { ...map.sources, "apps/api/src/badges/store.ts": [0] },
      },
      changes: [{ status: "M", file: "apps/api/migrations/0502_badges.sql" }],
      diffOf: () => "@@ -2 +2 @@",
      read: (f: string) => files[f] ?? "",
      sourceFiles: Object.keys(files),
    });
    expect(r.mode).toBe("some");
    expect(r.tests).toEqual(expect.arrayContaining(["apps/api/test/badge-rules.test.ts", map.tests[0]]));
    expect(r.tests).not.toContain("apps/api/test/other-1.test.ts");
    expect(r.notes.join(" ")).toMatch(/changes award_badge, badges/);
    expect(
      migrationObjects('update "public"."users" set x = 1; drop index if exists users_x; truncate table jobs'),
    ).toEqual(["jobs", "users"]);
  });

  it("runs the tests that read repository files for a web or docs change", () => {
    const r = run([{ status: "M", file: "apps/web/src/app/page.tsx" }]);
    expect(r.mode).toBe("some");
    expect(r.tests).toContain("apps/api/test/ci-changes.test.ts");
  });

  it("doesn't trust a missing or old map, and runs only the chosen files when most are picked", () => {
    expect(select({ map: null, changes: [], diffOf: () => "", read: () => "", sourceFiles: [] })).toMatchObject({
      mode: "all",
      reason: "no test impact map",
    });
    const old = { ...map, created: "2026-01-01T00:00:00Z" };
    expect(
      select({ map: old, changes: [{ status: "M", file: "x.ts" }], diffOf: () => "", read: () => "", sourceFiles: [] })
        .mode,
    ).toBe("all");
    const small = buildMap(records, "abc");
    const r = select({
      map: small,
      changes: [{ status: "M", file: "apps/api/src/app.ts" }],
      diffOf: () => "@@ -5 +5 @@",
      read: (f: string) => sources[f] ?? "",
      sourceFiles: [],
    });
    // ADR 0539: no share runs everything any more (run 1853 fell to "all" for 390 of 499 files).
    expect(r.mode).toBe("some");
  });

  // ADR 0531: runs of 01.12.2026 (1704, 1711, 1714, 1733, 1739) fell to "all" for one helper each.
  describe("a changed test helper or fixture", () => {
    const files: Record<string, string> = {
      ...sources,
      "apps/api/vitest.config.ts":
        'export default { test: { globalSetup: ["./test/global-setup.ts"], setupFiles: ["./test/worker-setup.ts"] } };',
      "apps/api/test/global-setup.ts": "export default async function setup() {}",
      "apps/api/test/worker-setup.ts": 'import "./network-guard.js";',
      "apps/api/test/network-guard.ts": "export function guard() {}",
      "apps/api/test/prepare-run.ts": 'import { sandbox } from "./process-sandbox.js";\nexport function prepare() {}',
      "apps/api/test/process-sandbox.ts": "export function sandbox() {}",
      "apps/api/test/badges.test.ts": 'import { prepare } from "./prepare-run.js";',
      "apps/api/test/access.test.ts": 'readFileSync(new URL("./fixtures/golden.json", import.meta.url))',
      "apps/api/test/fixtures/golden.json": "{}",
      "apps/api/test/fixtures/unused.json": "{}",
      "apps/api/test/lonely.ts": "export const x = 1;",
    };
    const pick = (file: string, status = "M") =>
      select({
        map,
        changes: [{ status, file }],
        diffOf: () => "@@ -1 +1 @@",
        read: (f: string) => files[f] ?? "",
        sourceFiles: Object.keys(files),
      });

    it("reads the setup files from vitest.config.ts", () => {
      expect(setupRoots(files["apps/api/vitest.config.ts"]!)).toEqual([
        "apps/api/test/global-setup.ts",
        "apps/api/test/worker-setup.ts",
      ]);
    });

    it("runs the test files that import it, also through another helper", () => {
      expect(pick("apps/api/test/prepare-run.ts")).toMatchObject({
        mode: "some",
        tests: ["apps/api/test/badges.test.ts"],
      });
      expect(pick("apps/api/test/process-sandbox.ts").tests).toEqual(["apps/api/test/badges.test.ts"]);
    });

    it("runs the test files that name a fixture", () => {
      expect(pick("apps/api/test/fixtures/golden.json")).toMatchObject({
        mode: "some",
        tests: ["apps/api/test/access.test.ts"],
      });
    });

    it("runs everything when the test setup reaches it, or nothing tells who uses it", () => {
      expect(pick("apps/api/test/worker-setup.ts")).toMatchObject({
        mode: "all",
        reason: expect.stringContaining("test setup"),
      });
      expect(pick("apps/api/test/network-guard.ts")).toMatchObject({
        mode: "all",
        reason: expect.stringContaining("through worker-setup.ts"),
      });
      expect(pick("apps/api/test/fixtures/unused.json").mode).toBe("all");
      expect(pick("apps/api/test/lonely.ts").mode).toBe("all");
      expect(pick("apps/api/test/prepare-run.ts", "D").mode).toBe("all");
      // Without vitest.config.ts nothing can be told.
      expect(
        select({
          map,
          changes: [{ status: "M", file: "apps/api/test/prepare-run.ts" }],
          diffOf: () => "",
          read: (f: string) => (f.endsWith("vitest.config.ts") ? "" : (files[f] ?? "")),
          sourceFiles: Object.keys(files),
        }).mode,
      ).toBe("all");
    });
  });

  it("runs the tests of the code that names a file the API reads at run time", () => {
    const files: Record<string, string> = {
      ...sources,
      "apps/api/src/badges/award.ts": `${sources["apps/api/src/badges/award.ts"]}const SKILLS = join(here, "agent-skills");\n`,
      "apps/api/agent-skills/trainer/SKILL.md": "# Trainer",
      "apps/api/src/badges/badge.json": "{}",
    };
    const pick = (file: string) =>
      select({
        map,
        changes: [{ status: "M", file }],
        diffOf: () => "@@ -1 +1 @@",
        read: (f: string) => files[f] ?? "",
        sourceFiles: Object.keys(files),
      });
    expect(
      apiReaders("apps/api/agent-skills/trainer/SKILL.md", Object.keys(files), (f: string) => files[f] ?? ""),
    ).toEqual(["apps/api/src/badges/award.ts"]);
    const r = pick("apps/api/agent-skills/trainer/SKILL.md");
    expect(r.mode).toBe("some");
    expect(r.tests).toContain("apps/api/test/badges.test.ts");
    // A file under src/ nobody names: everything, as before.
    expect(pick("apps/api/src/badges/badge.json").mode).toBe("all");
  });

  describe("a map that can't be trusted runs everything (ADR 0531)", () => {
    // The describe's map: 122 test files, so a choice stays a small share of them.
    const good = map;
    const change = [{ status: "M", file: "apps/api/src/badges/award.ts" }];
    const choose = (m: unknown, sourceFiles: string[] = Object.keys(sources)) =>
      select({
        map: m,
        changes: change,
        diffOf: () => "@@ -2 +2 @@",
        read: (f: string) => sources[f] ?? "",
        sourceFiles,
      });

    it("warns past 48 hours while keeping the three-day trust limit for test selection", () => {
      const now = Date.parse(good.created);
      const twoDays = now + 48 * 3_600_000;
      expect(freshnessWarning(good, twoDays)).toBeNull();
      expect(freshnessWarning(good, twoDays + 1)).toContain("48 hours");
      expect(distrust(good, [], twoDays + 1)).toBeNull();
      expect(distrust(good, [], now + 72 * 3_600_000 + 1)).toContain("days old");
      expect(freshnessWarning(undefined, now)).toContain("No valid test impact map");
    });

    it("chooses a part with a good map", () => {
      expect(mapProblem(good)).toBeNull();
      expect(choose(good).mode).toBe("some");
    });

    it("finds what is wrong with a map", () => {
      const broken: [string, unknown][] = [
        ["not an object", []],
        ["version", { ...good, version: 2 }],
        ["no date", { ...good, created: "yesterday" }],
        ["no test files", { ...good, tests: [] }],
        ["not a test file", { ...good, tests: ["../../etc/passwd"] }],
        ["not a test file", { ...good, tests: ["apps/api/src/app.ts"] }],
        ["twice", { ...good, tests: [good.tests[0], good.tests[0]] }],
        ["not a repository path", { ...good, sources: { "/etc/passwd": [0] } }],
        ["not a repository path", { ...good, sources: { "apps/../../x.ts": [0] } }],
        ["outside the list", { ...good, sources: { "apps/api/src/x.ts": [good.tests.length] } }],
        ["outside the list", { ...good, sources: { "apps/api/src/x.ts": ["0"] } }],
        ["names that aren't", { ...good, baselineNames: { "apps/api/src/x.ts": [1] } }],
      ];
      for (const [problem, m] of broken) expect(mapProblem(m), problem).toContain(problem);
    });

    it("runs everything for a missing, broken, foreign, old or unknown-file map, never fewer tests", () => {
      for (const m of [null, undefined, "", {}, { ...good, version: 2 }, { ...good, sources: { "/x": [0] } }])
        expect(choose(m).mode).toBe("all");
      expect(choose({ ...good, created: "2026-01-01T00:00:00Z" }).reason).toMatch(/days old/);
      // The branch has test files the map doesn't know: it is another tree's map.
      const branch = [
        ...Object.keys(sources),
        "apps/api/test/a.test.ts",
        "apps/api/test/b.test.ts",
        "apps/api/test/c.test.ts",
      ];
      expect(choose(good, branch)).toMatchObject({ mode: "all", reason: expect.stringContaining("the map knows") });
      expect(distrust(good, ["apps/api/test/badges.test.ts", "apps/api/test/access.test.ts"])).toBeNull();
    });

    it("reads a map's file only when it is valid JSON of a valid map", () => {
      expect(readMap(JSON.stringify(good)).map).toEqual(good);
      expect(readMap("{ not json").problem).toBe("not JSON");
      expect(readMap("").problem).toBe("not JSON");
      expect(readMap(JSON.stringify({ ...good, version: 0 })).problem).toMatch(/version/);
      expect(readMap(" ".repeat((32 << 20) + 1)).problem).toMatch(/larger than/);
    });

    it("writes only two fixed refs", () => {
      expect([MAP_REF, TRIAL_REF]).toEqual(["refs/heads/ci/impact-map", "refs/heads/ci/impact-map-trial"]);
    });
  });

  it("names the failed files a selection would have missed", () => {
    expect(
      misses({ mode: "some", tests: ["apps/api/test/a.test.ts"] }, [
        "apps/api/test/a.test.ts",
        "apps/api/test/b.test.ts",
      ]),
    ).toEqual(["apps/api/test/b.test.ts"]);
    expect(misses({ mode: "all", tests: [] }, ["apps/api/test/b.test.ts"])).toEqual([]);
  });
});

describe("a route change for the pre-push check, without the map (ADR 0539)", () => {
  const now: Record<string, string> = {
    "apps/api/src/badges/routes.ts":
      "export const LIMIT = 3;\nexport async function badgeRoutes(app) {\n  app.get('/v1/badges', async () => {\n    return LIMIT;\n  });\n}\n",
    "apps/api/src/badges/award.ts": "export function award() {\n  return 1;\n}\n",
    "apps/api/src/coupons/routes.ts":
      "export async function couponRoutes(files) {\n  files.post('/v1/coupons', h);\n}\n",
  };
  const before: Record<string, string> = {
    "apps/api/src/old/routes.ts": "export function r(app) {\n  app.get('/x', h);\n}\n",
  };
  const why = (changes: { status: string; file: string }[], lines: Record<string, string> = {}) =>
    routeChange({
      changes,
      diffOf: (f: string) => lines[f] ?? "@@ -1 +1 @@",
      read: (f: string) => now[f] ?? "",
      readOld: (f: string) => before[f] ?? "",
    });
  const routesTs = "apps/api/src/badges/routes.ts";

  it("finds a route's own lines, a routes file's constant, a new or removed routes file, contracts and MCP tools", () => {
    expect(why([{ status: "M", file: routesTs }], { [routesTs]: "@@ -3 +3 @@" })).toMatch(/path, schema or options/);
    expect(why([{ status: "M", file: routesTs }], { [routesTs]: "@@ -1 +1 @@" })).toMatch(/constant/);
    expect(why([{ status: "A", file: "apps/api/src/coupons/routes.ts" }])).toMatch(/new, with routes/);
    expect(why([{ status: "D", file: "apps/api/src/old/routes.ts" }])).toMatch(/is gone/);
    expect(why([{ status: "M", file: "packages/contracts/src/plans.ts" }])).toMatch(/shapes/);
    expect(why([{ status: "M", file: "apps/api/src/modules/mcp/tools.ts" }])).toMatch(/shapes/);
    expect(CHANGE_ROUTE_TESTS).toEqual(["test/mcp.test.ts", "test/openapi.test.ts"]);
  });

  it("finds none for a handler's body, a file without routes, or a test", () => {
    expect(why([{ status: "M", file: routesTs }], { [routesTs]: "@@ -4 +4 @@" })).toBeNull();
    expect(
      why([{ status: "M", file: "apps/api/src/badges/award.ts" }], { "apps/api/src/badges/award.ts": "@@ -2 +2 @@" }),
    ).toBeNull();
    expect(why([{ status: "A", file: "apps/api/src/badges/award.ts" }])).toBeNull();
    expect(why([{ status: "M", file: "apps/api/test/badges.test.ts" }])).toBeNull();
  });
});

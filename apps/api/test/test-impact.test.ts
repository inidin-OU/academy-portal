// The test impact map and how it chooses the test files for a change of source code (ADR 0361, 0531), on small
// made-up maps and changes. The other rules (toolchain, migrations, test helpers, files read at run time, a map it
// can't trust) and the pre-push route check are in test-impact-fallbacks.test.ts.
import { describe, expect, it } from "vitest";
import {
  additiveMigration,
  buildMap,
  CORE_START,
  ROUTE_TESTS,
  select,
  TREE_TESTS,
  // @ts-expect-error a plain ES module of the repository's scripts, without types
} from "../../../scripts/test-impact.mjs";
// @ts-expect-error the same
import { changedLines, placeChanges } from "../../../scripts/test-impact-places.mjs";
// @ts-expect-error the same
import { ffmpegTests, plan } from "../../../scripts/test-impact-plan.mjs";
// @ts-expect-error the same
import { importers } from "../../../scripts/test-impact-users.mjs";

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

describe("the test impact map", () => {
  it("counts only what a file runs beyond starting the app", () => {
    const map = buildMap(records, "abc");
    expect(map.tests).toEqual(["apps/api/test/access.test.ts", "apps/api/test/badges.test.ts"]);
    const of = (file: string) => (map.sources[file] ?? []).map((i: number) => map.tests[i]);
    // A request runs app.ts's hook in both; badges' handler only in badges; registering the routes in neither.
    expect(of("apps/api/src/app.ts")).toEqual(["apps/api/test/access.test.ts", "apps/api/test/badges.test.ts"]);
    expect(of("apps/api/src/badges/routes.ts")).toEqual(["apps/api/test/badges.test.ts"]);
    expect(of("apps/api/src/badges/award.ts")).toEqual(["apps/api/test/badges.test.ts"]);
    expect(map.baselineNames["apps/api/src/badges/routes.ts"]).toEqual(["badgeRoutes"]);
  });

  it("refuses records without the baseline", () => {
    expect(() => buildMap(records.slice(1))).toThrow(/impact-baseline/);
  });
});

describe("reading changes", () => {
  it("takes the new side's lines of each hunk, around a pure deletion too", () => {
    expect(changedLines("@@ -3,2 +3,3 @@\n-a\n+b\n@@ -10 +11 @@\n-x\n+y\n@@ -20,4 +21,0 @@\n")).toEqual([
      3, 4, 5, 11, 21, 22,
    ]);
  });

  it("tells a function's inside from code outside every function, and leaves out imports and types", () => {
    const source = [
      'import { x } from "./x.js";', // 1
      "export const PRICES = { pro: 24.9 };", // 2
      "type Plan = 'pro';", // 3
      "export async function badgeRoutes(app) {", // 4
      "  app.get('/v1/badges', async () => {", // 5
      "    return award();", // 6
      "  });", // 7
      "}", // 8
      "const helper = (a) => a + 1;", // 9
      "// a note", // 10
    ].join("\n");
    expect(placeChanges(source, [6])).toMatchObject({ names: [""], topLevel: false });
    expect(placeChanges(source, [4])).toMatchObject({ names: ["badgeRoutes"], topLevel: false });
    expect(placeChanges(source, [9])).toMatchObject({ names: ["helper"], topLevel: false });
    expect(placeChanges(source, [1, 3, 10])).toMatchObject({ names: [], topLevel: false });
    expect(placeChanges(source, [2])).toMatchObject({ names: [], topLevel: true });
  });

  it("counts a route call's own lines as that route's, and comments nowhere", () => {
    const routes = [
      "export async function badgeRoutes(app, { redis }) {", // 1
      "  // routes for badges", // 2
      "  app.post(", // 3
      '    "/v1/badges",', // 4
      "    { schema: { body: Body } },", // 5
      "    async () => 1,", // 6
      "  );", // 7
      '  app.addHook("onRequest", check);', // 8
      '  const cached = redis.get("k");', // 9
      "}", // 10
    ].join("\n");
    expect(placeChanges(routes, [2])).toMatchObject({ names: [], topLevel: false });
    expect(placeChanges(routes, [4, 5])).toMatchObject({ names: [""], topLevel: false });
    expect(placeChanges(routes, [8])).toMatchObject({ names: ["badgeRoutes"], topLevel: false });
    expect(placeChanges(routes, [9])).toMatchObject({ names: ["badgeRoutes"], topLevel: false });
    // Which lines are a route's own (path, schema, options), and which function registers routes.
    expect(placeChanges(routes, [4, 5])).toMatchObject({ routes: true, plugins: ["badgeRoutes"], hasRoutes: true });
    expect(placeChanges(routes, [9])).toMatchObject({ routes: false });
    // A handler's first line may hold the path too: it counts as the route's.
    expect(placeChanges(routes, [6])).toMatchObject({ routes: true });
    expect(placeChanges("export function load() {\n  return 1;\n}\n", [2])).toMatchObject({
      plugins: [],
      hasRoutes: false,
    });
  });

  it("knows a route by its path whatever names the instance, and not a client's call", () => {
    const source = [
      "export function partRoutes(files, tab, client) {", // 1
      '  files.post("/v1/parts", async () => 1);', // 2
      "  tab.get(`/v1/tab/${kind}`, show);", // 3
      "  client.get(url);", // 4
      '  this.get("/api/resource");', // 5
      "}", // 6
    ].join("\n");
    expect(placeChanges(source, [2])).toMatchObject({ routes: true, hasRoutes: true });
    expect(placeChanges(source, [3])).toMatchObject({ routes: true });
    expect(placeChanges(source, [4])).toMatchObject({ routes: false });
    expect(placeChanges(source, [5])).toMatchObject({ routes: false });
  });

  it("knows a migration that only adds", () => {
    expect(
      additiveMigration(
        "create table t (id int);\ncreate index on t (id);\ninsert into t values (1);\ngrant select on t to academy_app;",
      ),
    ).toBe(true);
    expect(additiveMigration("alter table t add column n text; -- drop nothing")).toBe(true);
    expect(additiveMigration("alter table t drop column n;")).toBe(false);
    expect(additiveMigration("update t set n = 1;")).toBe(false);
    expect(additiveMigration("create or replace function f() returns int as $$ select 1 $$ language sql;")).toBe(false);
    expect(additiveMigration("alter table t alter column n set not null;")).toBe(false);
  });

  it("finds who imports a file, also through a workspace package", () => {
    const files: Record<string, string> = {
      "apps/api/src/a.ts": 'import { b } from "./b.js";\nimport { C } from "@academy/contracts";',
      "apps/api/src/b.ts": "export const b = 1;",
      "packages/contracts/src/index.ts": 'export * from "./plans.js";',
      "packages/contracts/src/plans.ts": "export const C = 1;",
    };
    const by = importers(Object.keys(files), (f: string) => files[f]!, {
      "@academy/contracts": "packages/contracts/src/index.ts",
    });
    expect([...by["apps/api/src/b.ts"]]).toEqual(["apps/api/src/a.ts"]);
    expect([...by["packages/contracts/src/index.ts"]]).toEqual(["apps/api/src/a.ts"]);
    expect([...by["packages/contracts/src/plans.ts"]]).toEqual(["packages/contracts/src/index.ts"]);
  });
});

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
  const routesTs = "apps/api/src/badges/routes.ts";

  it("picks the tests that run a changed handler, and changed test files", () => {
    const r = run(
      [
        { status: "M", file: routesTs },
        { status: "A", file: "apps/api/test/new.test.ts" },
      ],
      { [routesTs]: "@@ -3 +3 @@" },
    );
    expect(r).toMatchObject({
      mode: "some",
      tests: ["apps/api/test/badges.test.ts", "apps/api/test/new.test.ts", ...TREE_TESTS].sort(),
    });
    // A handler's body is not the route's path, schema or options.
    expect(r.tests).not.toContain("apps/api/test/signed-in-only.test.ts");
  });

  it("runs everything when a start function of the app's core changes; elsewhere the route tests and the app's start", () => {
    expect(run([{ status: "M", file: "apps/api/src/app.ts" }], { "apps/api/src/app.ts": "@@ -2 +2 @@" })).toMatchObject(
      { mode: "all", reason: expect.stringContaining("buildApp() runs when the app starts") },
    );
    // ADR 0539: runs 1866, 1876 and 1879 fell to "all" for such a function (viewOf, liveNamesOf).
    const r = run([{ status: "M", file: "apps/api/src/operator/operator.ts" }], {
      "apps/api/src/operator/operator.ts": "@@ -2 +2 @@",
    });
    expect(r.mode).toBe("some");
    expect(r.tests).toEqual(expect.arrayContaining([...ROUTE_TESTS, "apps/api/test/impact-baseline.test.ts"]));
    expect(r.notes.join(" ")).toMatch(/load\(\) runs when the app starts; its tests/);
  });

  it("counts app.ts's route groups in register/ as the app's core start", () => {
    const core = (file: string) => CORE_START.some((p: RegExp) => p.test(file));
    expect(core("apps/api/src/app.ts")).toBe(true);
    expect(core("apps/api/src/register/sign-in.ts")).toBe(true);
    // The parts config.ts's loader assembles the configuration from run at start like it.
    expect(core("apps/api/src/config.ts")).toBe(true);
    expect(core("apps/api/src/config-ai.ts")).toBe(true);
    expect(core("apps/api/src/config-c2pa.ts")).toBe(true);
    expect(core("apps/api/src/config-host-move.ts")).toBe(false);
    expect(core("apps/api/src/modules/badges/routes.ts")).toBe(false);
  });

  it("runs a route plugin's tests and the tests of every route, not everything, when the plugin's start code changes", () => {
    // Runs 8583 (oauthRoutes) and 8400 (scimRoutes) fell to "all" for this.
    const r = run([{ status: "M", file: routesTs }], { [routesTs]: "@@ -1 +1 @@" });
    expect(r.mode).toBe("some");
    expect(r.tests).toEqual(expect.arrayContaining(["apps/api/test/badges.test.ts", ...ROUTE_TESTS]));
    expect(r.notes.join(" ")).toMatch(/badgeRoutes\(\) register routes/);
  });

  it("runs the tests of every route for a new route, a route's own lines and a removed routes file", () => {
    // A new route without sign-in fails signed-in-only.test.ts.
    expect(run([{ status: "A", file: "apps/api/src/coupons/routes.ts" }]).tests).toEqual(
      expect.arrayContaining(ROUTE_TESTS),
    );
    expect(run([{ status: "M", file: routesTs }], { [routesTs]: "@@ -2 +2 @@" }).tests).toEqual(
      expect.arrayContaining(ROUTE_TESTS),
    );
    expect(run([{ status: "D", file: "apps/api/src/coupons/routes.ts" }]).tests).toEqual(
      expect.arrayContaining(ROUTE_TESTS),
    );
  });

  it("runs the tests of every route for a routes file's constants, the schemas and the MCP tools", () => {
    // A constant outside the handlers may be a route's schema or options.
    expect(run([{ status: "M", file: routesTs }], { [routesTs]: "@@ -6 +6 @@" }).tests).toEqual(
      expect.arrayContaining(ROUTE_TESTS),
    );
    // The OpenAPI reference is built from the contracts' schemas; every route needs an MCP tool or a reason.
    for (const file of ["packages/contracts/src/plans.ts", "apps/api/src/modules/mcp/tools-kits.ts"]) {
      const r = run([{ status: "M", file }]);
      expect(r.tests, file).toEqual(expect.arrayContaining(ROUTE_TESTS));
      expect(r.notes.join(" "), file).toMatch(/shapes the routes' description/);
    }
    // A file without routes: only the tests that run it.
    const award = "apps/api/src/badges/award.ts";
    expect(run([{ status: "M", file: award }], { [award]: "@@ -3 +3 @@" }).tests).not.toContain(
      "apps/api/test/openapi.test.ts",
    );
  });

  it("runs the tests that scan the whole tree for any change in apps or packages", () => {
    // A new source file may name the hosted installation; operator.test.ts reads every file as text.
    expect(run([{ status: "A", file: "apps/api/src/models/catalog.ts" }]).tests).toEqual(
      expect.arrayContaining(TREE_TESTS),
    );
  });

  it("runs the tests that read a changed file as text, and on a migration those that read migrations", () => {
    const tests: Record<string, string> = {
      "apps/api/test/config-doc.test.ts": 'readFileSync(new URL("../src/config.ts", import.meta.url))',
      "apps/api/test/privacy.test.ts": "readFileSync(new URL(`../migrations/${name}`, import.meta.url))",
      "apps/api/test/badges.test.ts": "",
    };
    const files: Record<string, string> = { ...sources, ...tests };
    // A map that knows these test files (one that doesn't know most of the branch's isn't trusted).
    const knowing = { ...map, tests: [...map.tests, ...Object.keys(tests).filter((t) => !map.tests.includes(t))] };
    const pick = (changes: { status: string; file: string }[]) =>
      select({
        map: knowing,
        changes,
        diffOf: () => "@@ -1 +1 @@",
        read: (f: string) => files[f] ?? "",
        sourceFiles: Object.keys(files),
      });
    expect(pick([{ status: "M", file: "apps/api/src/config.ts" }]).tests).toContain("apps/api/test/config-doc.test.ts");
    const m = pick([{ status: "A", file: "apps/api/migrations/0500_new.sql" }]);
    expect(m.mode).toBe("some");
    expect(m.tests).toContain("apps/api/test/privacy.test.ts");
    // Only test files that are there: the tree tests aren't in this made-up checkout.
    expect(m.tests).not.toContain("apps/api/test/operator.test.ts");
  });

  it("runs every test file the map doesn't know yet, whatever changed", () => {
    // A test file added or split after the night that built the map: nothing records what it runs yet.
    const files: Record<string, string> = {
      ...sources,
      ...Object.fromEntries(map.tests.map((t: string) => [t, ""])),
      "apps/api/test/split-new.test.ts": "",
      [BASELINE]: "",
    };
    const r = select({
      map,
      changes: [{ status: "M", file: routesTs }],
      diffOf: () => "@@ -3 +3 @@",
      read: (f: string) => files[f] ?? "",
      sourceFiles: Object.keys(files),
    });
    expect(r.mode).toBe("some");
    expect(r.tests).toEqual(["apps/api/test/badges.test.ts", "apps/api/test/split-new.test.ts"]);
    expect(r.notes.join(" ")).toContain("1 test file(s) the map doesn't know yet: they run");
  });

  it("keeps what the rules would pick when a fallback runs everything", () => {
    const r = run(
      [
        { status: "M", file: routesTs },
        { status: "M", file: "pnpm-lock.yaml" },
      ],
      { [routesTs]: "@@ -3 +3 @@" },
    );
    expect(r).toMatchObject({ mode: "all", reason: "pnpm-lock.yaml reaches every test" });
    expect(r.shadow).toContain("apps/api/test/badges.test.ts");
  });

  it("plans the steps around the choice", () => {
    const some = { mode: "some", tests: ["apps/api/test/badges.test.ts", "apps/api/test/labs.test.ts"] };
    expect(plan(some, [{ status: "M", file: routesTs }], ["apps/api/test/media.test.ts"])).toEqual({
      api: "some",
      learningStandards: false,
      labs: true,
      failover: false,
      ffmpeg: false,
      dependencies: false,
      packages: "changed",
      docs: false,
    });
    expect(plan({ mode: "some", tests: [] }, [{ status: "M", file: "apps/web/src/a.tsx" }])).toMatchObject({
      api: "none",
      labs: false,
    });
    expect(
      plan({ mode: "all", tests: [] }, [
        { status: "M", file: "apps/api/src/db/client.ts" },
        { status: "M", file: "pnpm-lock.yaml" },
      ]),
    ).toMatchObject({
      api: "all",
      learningStandards: true,
      labs: true,
      failover: true,
      ffmpeg: true,
      dependencies: true,
      packages: "all",
    });
    expect(
      plan({ mode: "some", tests: ["apps/api/test/media.test.ts"] }, [], ["apps/api/test/media.test.ts"]).ffmpeg,
    ).toBe(true);
    // The other packages: only the changed ones, unless a root file outside docs/ changed.
    expect(
      plan({ mode: "some", tests: [] }, [
        { status: "A", file: "docs/adr/0999-x.md" },
        { status: "M", file: "apps/web/a.ts" },
      ]),
    ).toMatchObject({ packages: "changed", docs: true });
    expect(plan({ mode: "some", tests: [] }, [{ status: "M", file: "scripts/licence-check.mjs" }]).packages).toBe(
      "all",
    );
  });

  it("finds the tests that reach ffmpeg", () => {
    const files: Record<string, string> = {
      "apps/api/src/badges/award.ts": 'spawn("ffprobe", args)',
      "apps/api/test/clip.test.ts": "needs ffmpeg",
      "apps/api/test/x.test.ts": "",
    };
    expect(ffmpegTests(map, Object.keys(files), (f: string) => files[f]!)).toEqual([
      "apps/api/test/badges.test.ts",
      "apps/api/test/clip.test.ts",
    ]);
  });

  it("adds the importers' tests for a change outside every function", () => {
    const r = run([{ status: "M", file: "apps/api/src/badges/routes.ts" }], {
      "apps/api/src/badges/routes.ts": "@@ -6 +6 @@",
    });
    expect(r.mode).toBe("some");
    expect(r.tests).toContain("apps/api/test/badges.test.ts");
    expect(r.notes.join(" ")).toMatch(/outside a function/);
  });
});

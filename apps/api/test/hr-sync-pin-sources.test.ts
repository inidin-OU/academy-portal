/**
 * Pinning tests for sourceFor (hr/sync.ts): which source each connection kind gets and with which address, the
 * address check before every call of a file, REST and self-hosted source (and whether it offers fields), the local
 * connector without its relay, OrangeHRM saving the refresh token it was given, and the same through runHrSync.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { HrFileSettings, HrKind, HrRestSettings } from "@academy/contracts";
import { loadConfig, type Config } from "../src/config.js";
import { withTenant } from "../src/db/client.js";
import { FACTORIAL_URL, Factorial } from "../src/hr/factorial.js";
import { HIBOB_URL, HiBob } from "../src/hr/hibob.js";
import { LocalConnector } from "../src/hr/local-connector.js";
import { PERSONIO_URL, Personio } from "../src/hr/personio.js";
import { F_HR_CREDENTIALS, sourceFor, type ConnectionRow } from "../src/hr/sync.js";
import { ProviderError } from "../src/integrations/http.js";
import type { ConnectorRelay } from "../src/knowledge/relay.js";
import { createTestApp, type TestContext } from "./helpers.js";
import { hrFixtures } from "./hr-open-source-fixtures.js";
import { pinOrg } from "./hr-sync-pin-kit.js";

let ctx: TestContext;
const { servers, fake } = hrFixtures(() => ctx);
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  for (const s of servers) await new Promise((resolve) => s.close(resolve));
  await ctx.close();
});

const creds = { clientId: "client", clientSecret: "client-secret" };
/** A connection row with every default; only what sourceFor reads matters. */
const row = (over: Partial<ConnectionRow>): ConnectionRow => ({
  id: randomUUID(),
  tenantId: randomUUID(),
  revision: 1,
  kind: "personio",
  credentials: "",
  database: null,
  oauthAuthorizedAt: null,
  fileSettings: null,
  restSettings: null,
  connectorId: null,
  ownedFields: [],
  identityOwnedFields: [],
  matchBy: "email",
  createPeople: true,
  deactivate: true,
  teamsFrom: null,
  confirmedAt: null,
  enabled: true,
  baseUrl: null,
  fieldMappings: {},
  syncTimeZone: "UTC",
  syncHour: 3,
  lastSyncDay: null,
  hookRequestedSeq: "0",
  hookProcessedSeq: "0",
  hookRevision: 1,
  hookRetryAt: null,
  ...over,
});
/** sourceFor's dependencies, without a test source, in the test or the production setting. */
const deps = (env: Config["env"] = "test", connectors?: ConnectorRelay) => ({
  config: { ...loadConfig(), env },
  sql: ctx.services.sql,
  keyring: ctx.services.keyring,
  redis: ctx.services.redis,
  ...(connectors ? { connectors } : {}),
});
/** The address a cloud adapter keeps (its constructor's `base`). */
const baseOf = (source: unknown) => (source as { base: string }).base;
const file = (over: Partial<HrFileSettings>) =>
  ({
    transport: "https",
    url: null,
    auth: "none",
    host: null,
    port: 22,
    path: null,
    hostKey: null,
    encoding: "utf-8",
    delimiter: "auto",
    layout: "standard",
    ...over,
  }) as HrFileSettings;
const rest = (url: string) =>
  ({
    url,
    auth: "bearer",
    headerName: null,
    tokenUrl: null,
    scope: null,
    itemsPath: null,
    idPath: "id",
    pagination: { mode: "none", param: "page", sizeParam: null, size: 100, start: 1, nextPath: null },
  }) as HrRestSettings;
const CSV_GUARD = "the file's server is not reachable from the internet";
const REST_GUARD = "the API's address is not reachable from the internet";
const HOST_GUARD = "the HR system's address is not reachable from the internet";

describe("HR sync pins: the source of each connection kind", () => {
  it.each([
    ["personio", Personio, PERSONIO_URL],
    ["factorial", Factorial, FACTORIAL_URL],
    ["hibob", HiBob, HIBOB_URL],
  ] as const)("%s: its own adapter; another address only outside production", (kind, Adapter, fixed) => {
    const source = sourceFor(deps(), row({ kind, baseUrl: "https://hr.example.test/" }), creds);
    expect(source).toBeInstanceOf(Adapter);
    expect(baseOf(source)).toBe("https://hr.example.test");
    expect(baseOf(sourceFor(deps("production"), row({ kind, baseUrl: "https://hr.example.test/" }), creds))).toBe(
      fixed,
    );
    expect(baseOf(sourceFor(deps(), row({ kind }), creds))).toBe(fixed);
  });

  it("a local connector needs the relay", () => {
    let refused: unknown = null;
    try {
      sourceFor(deps(), row({ kind: "connector" }), creds);
    } catch (err) {
      refused = err;
    }
    expect(refused).toMatchObject({
      statusCode: 503,
      code: "connector_offline",
      message: "connectors are not available here",
    });
    expect(sourceFor(deps("test", {} as ConnectorRelay), row({ kind: "connector" }), creds)).toBeInstanceOf(
      LocalConnector,
    );
  });

  const guarded: [string, ConnectionRow, string, string, string[]][] = [
    [
      "a file over HTTPS (its address)",
      row({
        kind: "file",
        fileSettings: file({ url: "ftp://files.example.test/people.csv", host: "ok.example.test" }),
      }),
      "CSV file",
      CSV_GUARD,
      ["check", "people", "fields"],
    ],
    [
      "a file over SFTP (its host)",
      row({ kind: "file", fileSettings: file({ transport: "sftp", host: "bad host", path: "/people.csv" }) }),
      "CSV file",
      CSV_GUARD,
      ["check", "people", "fields"],
    ],
    [
      "a REST API",
      row({ kind: "rest", restSettings: rest("ftp://api.example.test/people") }),
      "REST API",
      REST_GUARD,
      ["check", "people", "fields"],
    ],
    ...(["frappe", "odoo", "workday", "successfactors", "horilla", "orangehrm"] as const).map(
      (kind): [string, ConnectionRow, string, string, string[]] => [
        kind,
        row({ kind }),
        kind,
        HOST_GUARD,
        kind === "horilla" || kind === "orangehrm" ? ["check", "people"] : ["check", "people", "fields"],
      ],
    ),
  ];
  it.each(guarded)("%s: checked before every call", async (_name, c, provider, message, calls) => {
    const source = sourceFor(deps(), c, creds);
    expect(Object.keys(source)).toEqual(calls);
    for (const call of calls) {
      const answer = (source as unknown as Record<string, () => Promise<unknown>>)[call]!();
      await expect(answer).rejects.toBeInstanceOf(ProviderError);
      await expect(answer).rejects.toMatchObject({ provider, status: 0, message });
    }
  });

  it("OrangeHRM saves the refresh token it was given, at an address without its trailing slash", async () => {
    const f = await pinOrg(ctx, 0);
    const paths: string[] = [];
    const base = await fake((_req, url) => {
      paths.push(url.pathname);
      if (url.pathname === "/oauth2/token") return { json: { access_token: "a-1", refresh_token: "r-2" } };
      if (url.pathname === "/api/v2/pim/employees") return { json: { data: [], meta: { total: 0 } } };
      return undefined;
    });
    const [c] = await ctx.services.sql<ConnectionRow[]>`select *, last_sync_day::text from hr_connections
      where id = ${f.connectionId}`;
    const given = { clientId: "ohrm", clientSecret: "ohrm-secret", refreshToken: "r-1" };
    const source = sourceFor(deps(), { ...c!, kind: "orangehrm", baseUrl: `${base}/` }, given);
    expect(await source.check()).toBe("OrangeHRM (0 people)");
    expect(paths).toEqual(["/oauth2/token", "/api/v2/pim/employees"]);
    const [after] = await ctx.services
      .sql`select credentials, revision from hr_connections where id = ${f.connectionId}`;
    const saved = await withTenant(ctx.services.sql, { tenantId: f.tid }, (tx) =>
      ctx.services.keyring.openJson(tx, f.tid, F_HR_CREDENTIALS, JSON.parse(after!.credentials)),
    );
    expect(saved).toEqual({ clientId: "ohrm", clientSecret: "ohrm-secret", refreshToken: "r-2" });
    expect(after!.revision).toBe(1);
  });

  it("through a run: the check's refusal and the missing relay are failed runs", async () => {
    const f = await pinOrg(ctx, 0);
    delete f.deps.source;
    const sql = ctx.services.sql;
    const failure = async (kind: HrKind, update: () => Promise<unknown>) => {
      await update();
      const run = await f.run({ mode: "preview", trigger: "manual" });
      expect(run.counts).toEqual({});
      return { kind, status: run.status, error: run.error, errorCode: run.errorCode };
    };
    const csv = JSON.stringify(file({ url: "ftp://files.example.test/people.csv" }));
    const api = JSON.stringify(rest("ftp://api.example.test/people"));
    const outcomes = [
      await failure(
        "file",
        () => sql`update hr_connections set kind = 'file', file_settings = ${csv}::text::jsonb
        where id = ${f.connectionId}`,
      ),
      await failure(
        "rest",
        () => sql`update hr_connections set kind = 'rest', file_settings = null,
        rest_settings = ${api}::text::jsonb where id = ${f.connectionId}`,
      ),
      await failure(
        "frappe",
        () => sql`update hr_connections set kind = 'frappe', rest_settings = null
        where id = ${f.connectionId}`,
      ),
      await failure("connector", () => sql`update hr_connections set kind = 'connector' where id = ${f.connectionId}`),
    ];
    const failed = (kind: HrKind, error: string, errorCode: string) => ({ kind, status: "failed", error, errorCode });
    expect(outcomes).toEqual([
      failed("file", `CSV file: ${CSV_GUARD}`, "integration_provider"),
      failed("rest", `REST API: ${REST_GUARD}`, "integration_provider"),
      failed("frappe", `frappe: ${HOST_GUARD}`, "integration_provider"),
      failed("connector", "connectors are not available here", "connector_offline"),
    ]);
  });
});

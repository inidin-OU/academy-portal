// The test app and the small tools every API test file uses: an app on the test database with its services,
// unique slugs, the bearer header, the time zones a calendar test runs in, the platform schema switch, a
// failure's code and how long to wait in CI. Its own module so the other helpers can build on it.
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "../../src/config.js";
import { buildApp } from "../../src/app.js";
import { ProcessSandbox } from "../process-sandbox.js";
import { createServices, type Services } from "../../src/services.js";
import type { Sql } from "../../src/db/client.js";
import { PLATFORM_TABLES } from "../../src/db/platform-tables.js";
import type { OpsEvent } from "../../src/http/log-redaction.js";

/** The running test app, its services and settings, and how to close them after the file. */
export interface TestContext {
  app: FastifyInstance;
  services: Services;
  /** The settings the app and its services run with (the platform's provider accounts are read into it). */
  config: ReturnType<typeof loadConfig>;
  close(): Promise<void>;
}

/** Each test app's services, so `signup(app)` can read the link from the mail the app sent (ADR 0422). */
export const servicesOf = new WeakMap<FastifyInstance, Services>();
/** For an app built without `createTestApp` (scripts/learning-standards-browser.ts): `signup(app)` needs its services. */
export const rememberServices = (app: FastifyInstance, services: Services) => void servicesOf.set(app, services);

/**
 * An app on the test database. Lab runs go to a sandbox in this process (test/process-sandbox.ts) unless
 * `{ nodes: true }`: then to lab nodes, as on a server, which a test brings itself (test/lab-node/, ADR 0497).
 * `onClientEvent` receives the errors browsers and the learning app report (ADR 0669).
 */
export async function createTestApp(
  overrides: Partial<ReturnType<typeof loadConfig>> = {},
  { nodes = false, onClientEvent }: { nodes?: boolean; onClientEvent?: (event: OpsEvent, count: number) => void } = {},
): Promise<TestContext> {
  const config = { ...loadConfig(), logLevel: "silent" as const, ...overrides };
  // Strict isolation needs root (CI runs labs.test.ts again as root).
  const sandbox = nodes ? undefined : new ProcessSandbox({ isolate: process.getuid?.() === 0 });
  const services = createServices(config, console, sandbox ? { sandbox } : {});
  const app = await buildApp(config, services, { onClientEvent });
  await app.ready();
  servicesOf.set(app, services);
  return {
    app,
    services,
    config,
    async close() {
      await app.close();
      await services.close();
    },
  };
}

/** A slug no other test file uses: the prefix and eight random hex digits. */
export const uniqueSlug = (prefix = "org") => `${prefix}-${randomBytes(4).toString("hex")}`;

/**
 * The test database's address with its sessions in `zone` (postgres.js sends the URL's parameters when it
 * connects): code that cuts a calendar day or month must come out the same in Paris (production), far east and
 * in UTC (CI).
 */
export function databaseUrlInZone(url: string, zone: string): string {
  const u = new URL(url);
  u.searchParams.set("TimeZone", zone);
  return u.toString();
}

/** The zones a calendar test runs in: production's, one far east of it with its own daylight saving time, and CI's. */
export const SESSION_ZONES = ["Europe/Paris", "Pacific/Auckland", "UTC"] as const;

/** The header that signs a request in with a session's token. */
export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/**
 * Runs `fn` with the operator's tables in the console's schema `platform`, as on a server after the move (ADR 0449):
 * the console's database setup moves them by ALTER TABLE … SET SCHEMA, rows, constraints and policies with them.
 * Back to `public` afterwards, also when `fn` fails. Each test worker has its own database and runs its files one
 * after the other, so no other test sees the move.
 */
export async function withPlatformSchema<T>(sql: Sql, fn: () => Promise<T>): Promise<T> {
  const moved: string[] = [];
  try {
    for (const table of PLATFORM_TABLES) {
      const [here] = await sql<{ here: boolean }[]>`select to_regclass(${`public.${table}`}) is not null as here`;
      if (!here?.here) continue;
      // The names are this module's own constants, never input.
      await sql.unsafe(`alter table public.${table} set schema platform`);
      moved.push(table);
    }
    return await fn();
  } finally {
    for (const table of moved.reverse()) await sql.unsafe(`alter table platform.${table} set schema public`);
  }
}

/**
 * The code of a failure, not its wording (ADR 0518): an SQLSTATE or Node's `err.code`, else that of its
 * cause (fetch wraps the network's error), else of the first of several. Null when it didn't fail.
 */
export async function failureCode(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
    return null;
  } catch (err) {
    type Coded = { code?: unknown; cause?: Coded; errors?: Coded[] };
    const e = err as Coded;
    const code = e.code ?? e.cause?.code ?? e.cause?.errors?.[0]?.code ?? e.errors?.[0]?.code;
    return typeof code === "string" ? code : "uncoded";
  }
}

/** Codes OpenSSL gives a certificate from an authority the client doesn't trust. */
export const UNTRUSTED_CERT =
  /^(?:UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT|UNABLE_TO_GET_ISSUER_CERT(?:_LOCALLY)?|CERT_SIGNATURE_FAILURE)$/;

/**
 * How long a test waits for something that happens on its own (a bot's reply, an event, a caption):
 * in CI up to 30 s, where up to four runs share a runner host and a case takes two to three times as
 * long (vitest.config.ts); on a developer's machine as given, so a real hang still shows soon.
 */
export const waitMs = (localMs: number): number =>
  process.env.CI || process.env.GITEA_ACTIONS || process.env.GITHUB_ACTIONS ? Math.max(localMs, 30_000) : localMs;

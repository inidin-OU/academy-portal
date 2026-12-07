/**
 * Shared by the pinning tests of hr/sync.ts (hr-sync-pin-*.test.ts): an organisation with members and one HR
 * connection, a source double that hands out the test's people (with a hook that runs while the people are read),
 * a fixed clock, and readers for a run's item rows in the order they were written, the links and the members.
 */
import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import type { HrRunView } from "@academy/contracts";
import { revokedKey } from "../src/auth/plugin.js";
import { loadConfig } from "../src/config.js";
import { withTenant } from "../src/db/client.js";
import type { HttpError } from "../src/errors.js";
import type { HrPerson } from "../src/hr/source.js";
import { F_HR_CREDENTIALS, runHrSync, type HrDeps } from "../src/hr/sync.js";
import { MemoryMailer } from "../src/mail/mailer.js";
import { addUser, bearer, signup, type TestContext } from "./helpers.js";

/** The clock of every pin: noon UTC, so a connection in its default zone (UTC) is on the day DAY. */
export const NOW = new Date("2026-06-01T12:00:00Z");
/** The local day the sync compares end dates with under NOW. */
export const DAY = "2026-06-01";
/** The run's text when it succeeded with error items. */
export const SOME_FAILED = "some people could not be taken over; see the list";
/** The text of hr_preview_stale. */
export const STALE = "The connection or people changed. Create and confirm a new preview.";

/** The options runHrSync takes. */
export type RunOptions = Parameters<typeof runHrSync>[2];

/** One hr_run_items row as the pins compare it. */
export interface ItemRow {
  externalId: string;
  email: string | null;
  userId: string | null;
  action: string;
  fields: string[];
  message: string | null;
}

/** A person of the HR system as the sync reads one: active, no end, a department. */
export const person = (externalId: string, email: string | null, extra: Partial<HrPerson> = {}): HrPerson => ({
  externalId,
  email,
  name: "Robin Example",
  active: true,
  endDate: null,
  fields: { department: "Research" },
  ...extra,
});

/** An expected item row of a person the sync knows here. */
export const item = (
  externalId: string,
  who: { id: string; email: string } | null,
  action: string,
  fields: string[] = [],
  message: string | null = null,
): ItemRow => ({ externalId, email: who?.email ?? null, userId: who?.id ?? null, action, fields, message });

/** The error a promise was refused with (status, code, text), or null when it was not refused. */
export const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: HttpError) => ({ status: e.statusCode, code: e.code, message: e.message }),
  );

/** Inserts the organisation's HR connection (Personio, sealed test credentials, all defaults) and gives its id. */
export async function connect(ctx: TestContext, tenantId: string): Promise<string> {
  return withTenant(ctx.services.sql, { tenantId }, async (tx) => {
    const creds = JSON.stringify(
      await ctx.services.keyring.sealJson(tx, tenantId, F_HR_CREDENTIALS, { clientId: "id", clientSecret: "secret" }),
    );
    const [c] = await tx<{ id: string }[]>`insert into hr_connections (tenant_id, kind, credentials, credentials_hint)
      values (${tenantId}, 'personio', ${creds}, 'test') returning id`;
    return c!.id;
  });
}

/** Readers of what a run wrote: item rows, links, members, sign-out marks and audit entries. */
function readers(ctx: TestContext, tid: string, connectionId: string) {
  const sql = ctx.services.sql;
  return {
    /** The run's item rows in the order the sync wrote them. */
    async items(runId: string): Promise<ItemRow[]> {
      return [
        ...(await sql<ItemRow[]>`select external_id, email, user_id, action, fields, message
          from hr_run_items where run_id = ${runId} order by id`),
      ];
    },
    /** The connection's person links, by external id. */
    async links() {
      return [
        ...(await sql<{ externalId: string; userId: string; missing: number; suspendedByHr: boolean }[]>`
          select external_id, user_id, missing, suspended_by_hr from hr_person_links
          where connection_id = ${connectionId} order by external_id`),
      ];
    },
    /** A member's row as the sync writes it. */
    async member(id: string) {
      const [u] = await sql<
        {
          email: string;
          name: string;
          firstName: string;
          lastName: string;
          roles: string[];
          department: string | null;
          location: string | null;
          managerId: string | null;
          suspendedAt: Date | null;
        }[]
      >`select email, name, first_name, last_name, roles, department, location, manager_id, suspended_at
        from users where id = ${id}`;
      return u!;
    },
    /** The member's sign-out mark in Redis, set when the sync suspended them. */
    revoked: (id: string) => ctx.services.redis.get(revokedKey(id)),
    /** The audit entries of these actions, oldest first. */
    async audits(actions: string[]) {
      return [
        ...(await sql<{ action: string; target: string; details: Record<string, unknown> }[]>`
          select action, target, details from audit_log
          where tenant_id = ${tid} and action in ${sql(actions)} order by seq`),
      ];
    },
  };
}

/** Proves the organisation's own domain (its members' addresses) for sign-in through the API; gives the domain. */
async function prove(ctx: TestContext, token: string, slug: string, tid: string): Promise<string> {
  const domain = `${slug}.test`;
  const response = await ctx.app.inject({
    method: "POST",
    url: "/v1/admin/sso/connections",
    headers: bearer(token),
    payload: {
      provider: "microsoft",
      name: "HR",
      directoryId: randomUUID(),
      clientId: "client",
      clientSecret: "secret-1234",
    },
  });
  if (response.statusCode >= 300) throw new Error(`sso connection: ${response.statusCode} ${response.body}`);
  const id = response.json().connection.id;
  const added = await ctx.app.inject({
    method: "POST",
    url: `/v1/admin/sso/connections/${id}/domains`,
    headers: bearer(token),
    payload: { domain },
  });
  if (added.statusCode >= 300) throw new Error(`sso domain: ${added.statusCode} ${added.body}`);
  await ctx.services.sql`update sso_domains set verified_at = now() where tenant_id = ${tid} and domain = ${domain}`;
  return domain;
}

/**
 * An organisation with `members` students (people p0, p1, … carry their addresses), one connection unless asked
 * otherwise, and the helpers the pins share. `people` and `during` may be replaced by a test at any time.
 */
export async function pinOrg(ctx: TestContext, members = 2, { connection = true } = {}) {
  const sql = ctx.services.sql;
  const org = await signup(ctx.app);
  const tid = org.user.tenantId;
  const users: { id: string; email: string }[] = [];
  for (let i = 0; i < members; i++) {
    const m = await addUser(ctx.app, org, "student");
    users.push({ id: m.user.id, email: m.user.email });
  }
  const connectionId = connection ? await connect(ctx, tid) : "";
  const mailer = new MemoryMailer();
  const box: { people: HrPerson[]; during: (() => Promise<unknown>) | null } = {
    people: users.map((u, i) => person(`p${i}`, u.email)),
    during: null,
  };
  const deps: HrDeps = {
    sql,
    keyring: ctx.services.keyring,
    identities: ctx.services.identities,
    redis: ctx.services.redis,
    config: loadConfig(),
    mailer,
    clock: () => NOW,
    source: () => ({
      check: async () => "test",
      people: async () => {
        await box.during?.();
        return structuredClone(box.people);
      },
    }),
  };
  const run = (opts: RunOptions) => runHrSync(deps, tid, opts);
  const preview = (actorId?: string) => run({ mode: "preview", trigger: "manual", actorId });
  const apply = (previewRunId?: string) => run({ mode: "apply", trigger: "manual", previewRunId });
  return Object.assign(box, {
    org,
    tid,
    users,
    connectionId,
    mailer,
    deps,
    run,
    preview,
    apply,
    /** Preview, then apply it: the connection is confirmed and the people are linked. */
    async confirm(): Promise<HrRunView> {
      const p = await preview();
      expect(p.status, p.error ?? "").toBe("succeeded");
      const done = await apply(p.id);
      expect(done.status, done.error ?? "").toBe("succeeded");
      return done;
    },
    ...readers(ctx, tid, connectionId),
    /** Proves the organisation's own domain (its members' addresses) for sign-in; gives the domain. */
    prove: () => prove(ctx, org.token, org.slug, tid),
  });
}

/** What pinOrg gives. */
export type PinOrg = Awaited<ReturnType<typeof pinOrg>>;

/**
 * What the onboarding routes of the integration API share: parameter schemas, paging, the acting identity, the
 * person lookup and the context built once per registration.
 */
import { z } from "zod";
import type { Role } from "@academy/contracts";
import type { Redis } from "ioredis";
import type { Tx } from "../../../db/client.js";
import type { Acting } from "../../../compliance/audit.js";
import { notFound } from "../../../errors.js";
import type { Mailer } from "../../../mail/mailer.js";
import { actorAudit, type AuthDeps, type IntegrationActor } from "../auth.js";

/** The OpenAPI security of a route: a machine client with this scope, a session or a personal token. */
export const secured = (scope: string) => [{ machine: [scope] }, { session: [] }, { personalToken: [] }];
/** Route parameters with one id. */
export const Id = z.object({ id: z.uuid() });
/** Route parameters with an id and the person's id. */
export const PersonParams = z.object({ id: z.uuid(), personId: z.uuid() });
/** The answer of a change that returns nothing else. */
export const Ok = z.object({ ok: z.literal(true) });
/** A date as ISO text, or null when there is none. */
export const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
/** One page of rows read with one row extra: the extra row tells whether a next page exists. */
export const page = <T extends { id: string }>(rows: T[], limit: number) => ({
  items: rows.slice(0, limit),
  next: rows.length > limit ? rows[limit - 1]!.id : null,
});
/** The paging cursor as a query parameter: null reads from the start. */
export const after = (a: string | undefined) => a ?? null;

/** The shared services' view of who acts: the administrator, or the machine client by its id. */
export const acting = (actor: IntegrationActor): Acting => {
  const base = actorAudit(actor);
  return { tenantId: actor.tenantId, userId: base.actorId, ...(base.details ? { details: base.details } : {}) };
};

/** A person of the organisation who is neither erased nor external, or a 404. */
export async function person(tx: Tx, id: string): Promise<{ id: string; joinedAt: Date | null; roles: Role[] }> {
  const [p] = await tx<{ id: string; joinedAt: Date | null; roles: Role[] }[]>`
    select id, joined_at, roles from users where id = ${id} and erased_at is null and not external`;
  if (!p) throw notFound("person");
  return p;
}

/** The services the onboarding routes need. */
export type OnboardingDeps = AuthDeps & { mailer: Mailer; redis: Redis };

/** Builds the shared context once per registration: the services and the mail settings for invitations. */
export function onboardingContext(deps: OnboardingDeps) {
  const mail = { sql: deps.sql, mailer: deps.mailer, config: deps.config };
  return { deps, mail };
}

/** What every onboarding route part receives. */
export type OnboardingContext = ReturnType<typeof onboardingContext>;

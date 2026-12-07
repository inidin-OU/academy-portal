import {
  LIFT_NOTICE_DAYS,
  RESTRICTION_PURPOSES,
  type ControllerRestrictionView,
  type ExceptionBasis,
  type Locale,
  type MyRightsView,
  type RestrictionExceptionView,
  type RestrictionGround,
  type RestrictionLiftView,
  type RestrictionPurpose,
} from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import { mailDayIn } from "../time/recipient.js";
import { zoneOfPerson } from "../time/zones.js";
import { HttpError } from "../errors.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import { ordered, rightsOfAccount } from "../policy/person-rights.js";

/**
 * The controller's side of a restriction (Art. 18 GDPR, ADR 0297). The person restricts in their
 * account; the platform applies it at once, provisionally, as the organisation's standing
 * instruction (for its members) or as the controller itself (for platform accounts), and the
 * controller reviews it:
 * - an exception under Art. 18(2), per purpose, with its basis and reason: that purpose's processing
 *   goes on where this controller processes; recorded, audited, shown and mailed to the person;
 * - lifting the restriction (the ground doesn't apply): the person is told first, by email, and it
 *   counts from LIFT_NOTICE_DAYS later (Art. 18(3)); the controller can cancel it until then.
 * Nothing ends by time alone. The person lifts or narrows their own restriction whenever they like.
 * Controllers: an organisation (tenantId) for the processing in it, the platform (null) for its
 * own accounts; each sees and changes only its own decisions.
 */

export interface DecisionBy {
  /** An administrator's membership in the organisation. */
  userId?: string;
  /** The platform's operator, as the console names them. */
  operator?: string;
}

export interface RestrictionDeps {
  sql: Sql;
  mailer: Mailer;
  webUrl: string;
}

type ExceptionRow = {
  id: string;
  purpose: RestrictionPurpose;
  basis: ExceptionBasis;
  reason: string;
  organisation: string | null;
  createdAt: Date;
};
type LiftRow = { id: string; organisation: string | null; reason: string; announcedAt: Date; effectiveAt: Date };

const exceptionView = (e: ExceptionRow): RestrictionExceptionView => ({
  id: e.id,
  purpose: e.purpose,
  basis: e.basis,
  reason: e.reason,
  organisation: e.organisation,
  since: e.createdAt.toISOString(),
});
const liftView = (l: LiftRow): RestrictionLiftView => ({
  id: l.id,
  organisation: l.organisation,
  reason: l.reason,
  announcedAt: l.announcedAt.toISOString(),
  effectiveAt: l.effectiveAt.toISOString(),
  effective: l.effectiveAt.getTime() <= Date.now(),
});

/** The controller's rows: an organisation's, or the platform's (tenant null). With `alias`, of that table alias. */
/**
 * The current restriction's date, read in SQL: compared there at the database's precision (a
 * JavaScript Date would drop the microseconds and match nothing).
 */
const SINCE = (sql: Sql | Tx, accountId: string) =>
  sql`(select restricted_at from person_rights where account_id = ${accountId})`;

const scope = (sql: Sql | Tx, tenantId: string | null, alias?: "e" | "l") =>
  alias === "e"
    ? tenantId
      ? sql`e.tenant_id = ${tenantId}`
      : sql`e.tenant_id is null`
    : alias === "l"
      ? tenantId
        ? sql`l.tenant_id = ${tenantId}`
        : sql`l.tenant_id is null`
      : tenantId
        ? sql`tenant_id = ${tenantId}`
        : sql`tenant_id is null`;

async function exceptionsOf(
  sql: Sql | Tx,
  accountId: string,
  tenantId?: string | null,
): Promise<RestrictionExceptionView[]> {
  const rows = await sql<ExceptionRow[]>`
    select e.id, e.purpose, e.basis, e.reason, t.name as organisation, e.created_at from person_restriction_exceptions e left join tenants t on t.id = e.tenant_id
    where e.account_id = ${accountId} and e.restriction_since = ${SINCE(sql, accountId)} and e.ended_at is null ${tenantId === undefined ? sql`` : sql`and ${scope(sql, tenantId, "e")}`}
    order by e.created_at`;
  return rows.map(exceptionView);
}

async function liftsOf(sql: Sql | Tx, accountId: string, tenantId?: string | null): Promise<RestrictionLiftView[]> {
  const rows = await sql<LiftRow[]>`
    select l.id, t.name as organisation, l.reason, l.announced_at, l.effective_at from person_restriction_lifts l left join tenants t on t.id = l.tenant_id
    where l.account_id = ${accountId} and l.restriction_since = ${SINCE(sql, accountId)} and l.cancelled_at is null ${tenantId === undefined ? sql`` : sql`and ${scope(sql, tenantId, "l")}`}
    order by l.announced_at`;
  return rows.map(liftView);
}

/** My restriction, as I see it in My account → Data: what it covers, who reviews it, their decisions. */
export async function myRestriction(sql: Sql, accountId: string): Promise<MyRightsView["restriction"]> {
  const r = await rightsOfAccount(sql, accountId);
  if (!r?.restrictedAt) return null;
  const orgs = await sql<
    { name: string }[]
  >`select distinct t.name from users u join tenants t on t.id = u.tenant_id where u.account_id = ${accountId} and u.erased_at is null order by t.name`;
  const [a] = await sql<
    { platform: boolean }[]
  >`select tenant_id is null as platform from accounts where id = ${accountId}`;
  return {
    since: r.restrictedAt.toISOString(),
    ground: r.restrictionGround!,
    purposes: ordered(r.restrictionPurposes ?? []),
    reviewers: [...(a?.platform ? [null] : []), ...orgs.map((o) => o.name)],
    exceptions: await exceptionsOf(sql, accountId),
    lifts: await liftsOf(sql, accountId),
  };
}

/** What a controller sees of a person's restriction, and its own decisions on it. */
export async function controllerView(
  sql: Sql | Tx,
  accountId: string,
  tenantId: string | null,
): Promise<ControllerRestrictionView> {
  const r = await rightsOfAccount(sql, accountId);
  if (!r?.restrictedAt) return { restriction: null, exceptions: [], lift: null, noticeDays: LIFT_NOTICE_DAYS };
  const [p] = await sql<{ p: string[] }[]>`select restriction_purposes_in(${accountId}, ${tenantId}) as p`;
  const lifts = await liftsOf(sql, accountId, tenantId);
  return {
    restriction: {
      since: r.restrictedAt.toISOString(),
      ground: r.restrictionGround!,
      purposes: ordered(r.restrictionPurposes ?? []),
      inEffect: ordered(p?.p ?? []),
    },
    exceptions: await exceptionsOf(sql, accountId, tenantId),
    lift: lifts[0] ?? null,
    noticeDays: LIFT_NOTICE_DAYS,
  };
}

const notRestricted = () =>
  new HttpError(409, "not_restricted", "this person has not restricted the processing of their data");

async function currentRestriction(tx: Tx, accountId: string): Promise<{ purposes: RestrictionPurpose[] }> {
  const [r] = await tx<{ restrictedAt: Date | null; restrictionPurposes: RestrictionPurpose[] | null }[]>`
    select restricted_at, restriction_purposes from person_rights where account_id = ${accountId} for update`;
  if (!r?.restrictedAt) throw notRestricted();
  return { purposes: r.restrictionPurposes ?? [] };
}

async function event(
  tx: Tx,
  accountId: string,
  kind: string,
  tenantId: string | null,
  purposes: RestrictionPurpose[] | null = null,
) {
  await tx`insert into person_rights_events (account_id, kind, purposes, tenant_id, by_platform) values (${accountId}, ${kind}, ${purposes}, ${tenantId}, ${tenantId === null})`;
}

async function personOf(
  sql: Sql | Tx,
  accountId: string,
): Promise<{ email: string; name: string; locale: Locale | null }> {
  const [a] = await sql<
    { email: string; name: string; locale: Locale | null }[]
  >`select email, name, locale from accounts where id = ${accountId}`;
  if (!a) throw new HttpError(404, "not_found", "account not found");
  return a;
}

async function controllerName(sql: Sql | Tx, tenantId: string | null): Promise<string> {
  if (!tenantId) return "Academy";
  const [t] = await sql<{ name: string }[]>`select name from tenants where id = ${tenantId}`;
  return t?.name ?? "";
}

/** Records an exception for one purpose (Art. 18(2)) and tells the person; returns its id. */
export async function grantException(
  deps: RestrictionDeps,
  input: {
    accountId: string;
    tenantId: string | null;
    purpose: RestrictionPurpose;
    basis: ExceptionBasis;
    reason: string;
    by: DecisionBy;
  },
): Promise<string> {
  const { sql } = deps;
  const id = await sql.begin(async (tx) => {
    const r = await currentRestriction(tx, input.accountId);
    if (!r.purposes.includes(input.purpose))
      throw new HttpError(409, "purpose_not_restricted", "the restriction doesn't cover this purpose");
    const [open] =
      await tx`select 1 from person_restriction_exceptions where account_id = ${input.accountId} and ${scope(tx, input.tenantId)}
      and restriction_since = ${SINCE(tx, input.accountId)} and purpose = ${input.purpose} and ended_at is null`;
    if (open) throw new HttpError(409, "exception_exists", "there is an exception for this purpose already");
    const [row] = await tx<{ id: string }[]>`
      insert into person_restriction_exceptions (account_id, tenant_id, restriction_since, purpose, basis, reason, decided_by_user, decided_by_operator)
      values (${input.accountId}, ${input.tenantId}, ${SINCE(tx, input.accountId)}, ${input.purpose}, ${input.basis}, ${input.reason}, ${input.by.userId ?? null}, ${input.by.operator ?? null})
      returning id`;
    await event(tx, input.accountId, "exception_granted", input.tenantId, [input.purpose]);
    return row!.id;
  });
  // The person sees it in My data at once; the email is the notice of it, best effort.
  try {
    const a = await personOf(sql, input.accountId);
    await deps.mailer.send(
      renderMail("rights_exception", a.locale, a.email, {
        name: a.name || a.email,
        organisation: await controllerName(sql, input.tenantId),
        link: `${deps.webUrl}/account#data`,
        topic: input.purpose,
        details: input.reason,
      }),
    );
  } catch {
    // Logged by the caller's request; the record stands.
  }
  return id;
}

/** Ends an exception of this controller; the purpose is restricted again at once. */
export async function endException(
  sql: Sql,
  input: { accountId: string; tenantId: string | null; exceptionId: string; by: DecisionBy },
): Promise<void> {
  await sql.begin(async (tx) => {
    const [e] = await tx<{ purpose: RestrictionPurpose }[]>`
      update person_restriction_exceptions set ended_at = now(), ended_by_user = ${input.by.userId ?? null}, ended_by_operator = ${input.by.operator ?? null}
      where id = ${input.exceptionId} and account_id = ${input.accountId} and ${scope(tx, input.tenantId)} and ended_at is null returning purpose`;
    if (!e) throw new HttpError(404, "not_found", "exception not found");
    await event(tx, input.accountId, "exception_ended", input.tenantId, [e.purpose]);
  });
}

/**
 * The controller lifts the restriction where it processes (Art. 18(3)): the person is told by email
 * first; only when that email went out is the lifting recorded, counting from LIFT_NOTICE_DAYS later.
 */
export async function announceLift(
  deps: RestrictionDeps,
  input: { accountId: string; tenantId: string | null; reason: string; by: DecisionBy },
): Promise<RestrictionLiftView> {
  const { sql } = deps;
  const a = await personOf(sql, input.accountId);
  const organisation = await controllerName(sql, input.tenantId);
  return sql.begin(async (tx) => {
    await currentRestriction(tx, input.accountId);
    const [open] =
      await tx`select 1 from person_restriction_lifts where account_id = ${input.accountId} and ${scope(tx, input.tenantId)}
      and restriction_since = ${SINCE(tx, input.accountId)} and cancelled_at is null`;
    if (open) throw new HttpError(409, "lift_announced", "the lifting of this restriction is announced already");
    const effectiveAt = new Date(Date.now() + LIFT_NOTICE_DAYS * 86_400_000);
    const [row] = await tx<{ id: string; announcedAt: Date }[]>`
      insert into person_restriction_lifts (account_id, tenant_id, restriction_since, reason, effective_at, decided_by_user, decided_by_operator)
      values (${input.accountId}, ${input.tenantId}, ${SINCE(tx, input.accountId)}, ${input.reason}, ${effectiveAt}, ${input.by.userId ?? null}, ${input.by.operator ?? null})
      returning id, announced_at`;
    await event(tx, input.accountId, "lift_announced", input.tenantId);
    // Inside the transaction: if the person can't be told, nothing is lifted.
    try {
      await deps.mailer.send(
        renderMail("rights_lift_announced", a.locale, a.email, {
          name: a.name || a.email,
          organisation,
          link: `${deps.webUrl}/account#data`,
          when: mailDayIn(effectiveAt, a.locale, await zoneOfPerson(sql, input.accountId, input.tenantId)),
          details: input.reason,
        }),
      );
    } catch {
      throw new HttpError(
        502,
        "notice_failed",
        "the person could not be told by email, so the restriction is not lifted; try again later",
      );
    }
    return liftView({
      id: row!.id,
      organisation: input.tenantId ? organisation : null,
      reason: input.reason,
      announcedAt: row!.announcedAt,
      effectiveAt,
    });
  });
}

/** Takes back an announced lifting of this controller (also after it took effect: the restriction counts again). */
export async function cancelLift(
  sql: Sql,
  input: { accountId: string; tenantId: string | null; by: DecisionBy },
): Promise<void> {
  await sql.begin(async (tx) => {
    await currentRestriction(tx, input.accountId);
    const done =
      await tx`update person_restriction_lifts set cancelled_at = now(), cancelled_by_user = ${input.by.userId ?? null}, cancelled_by_operator = ${input.by.operator ?? null}
      where account_id = ${input.accountId} and ${scope(tx, input.tenantId)} and restriction_since = ${SINCE(tx, input.accountId)} and cancelled_at is null`;
    if (!done.count) throw new HttpError(404, "not_found", "no lifting announced");
    await event(tx, input.accountId, "lift_cancelled", input.tenantId);
  });
}

/**
 * The person's own restriction: set, changed (ground, purposes) or lifted. A new request after a
 * controller's lifting took effect starts afresh (new date: earlier decisions don't carry over).
 * Lifted by the person, every controller's open exceptions and liftings end with it.
 */
export async function setOwnRestriction(
  sql: Sql,
  accountId: string,
  body: { restricted: boolean; ground?: RestrictionGround; purposes?: RestrictionPurpose[] },
): Promise<"restricted" | "restriction_changed" | "restriction_lifted" | null> {
  const purposes = ordered(body.purposes ?? RESTRICTION_PURPOSES);
  return sql.begin(async (tx) => {
    const [before] = await tx<
      {
        restrictedAt: Date | null;
        restrictionGround: RestrictionGround | null;
        restrictionPurposes: RestrictionPurpose[] | null;
      }[]
    >`
      select restricted_at, restriction_ground, restriction_purposes from person_rights where account_id = ${accountId} for update`;
    if (body.restricted) {
      const since = before?.restrictedAt ?? null;
      const [lifted] = since
        ? await tx`select 1 from person_restriction_lifts where account_id = ${accountId} and restriction_since = ${SINCE(tx, accountId)} and cancelled_at is null and effective_at <= now()`
        : [];
      if (!since || lifted) {
        await tx`
          insert into person_rights (account_id, restricted_at, restriction_ground, restriction_purposes) values (${accountId}, now(), ${body.ground!}, ${purposes})
          on conflict (account_id) do update set restricted_at = now(), restriction_ground = excluded.restriction_ground, restriction_purposes = excluded.restriction_purposes, updated_at = now()`;
        await tx`insert into person_rights_events (account_id, kind, ground, purposes) values (${accountId}, 'restricted', ${body.ground!}, ${purposes})`;
        return "restricted";
      }
      const same =
        before!.restrictionGround === body.ground &&
        ordered(before!.restrictionPurposes ?? []).join() === purposes.join();
      if (same) return null;
      await tx`update person_rights set restriction_ground = ${body.ground!}, restriction_purposes = ${purposes}, updated_at = now() where account_id = ${accountId}`;
      // Exceptions for purposes no longer restricted end with them.
      await tx`update person_restriction_exceptions set ended_at = now() where account_id = ${accountId} and restriction_since = ${SINCE(tx, accountId)}
        and ended_at is null and not (purpose = any(${purposes}::text[]))`;
      await tx`insert into person_rights_events (account_id, kind, ground, purposes) values (${accountId}, 'restriction_changed', ${body.ground!}, ${purposes})`;
      return "restriction_changed";
    }
    if (!before?.restrictedAt) return null;
    await tx`update person_restriction_exceptions set ended_at = now() where account_id = ${accountId} and restriction_since = ${SINCE(tx, accountId)} and ended_at is null`;
    await tx`update person_restriction_lifts set cancelled_at = now() where account_id = ${accountId} and restriction_since = ${SINCE(tx, accountId)} and cancelled_at is null and effective_at > now()`;
    await tx`update person_rights set restricted_at = null, restriction_ground = null, restriction_purposes = null, updated_at = now() where account_id = ${accountId}`;
    await tx`insert into person_rights_events (account_id, kind) values (${accountId}, 'restriction_lifted')`;
    return "restriction_lifted";
  });
}

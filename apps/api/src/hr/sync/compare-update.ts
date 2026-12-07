/**
 * The comparison's second step for one person found here: their identity, the fields and manager the HR system
 * leads, and whether they left or came back. A person's message and action are settled step by step, in this order.
 */
import type { UpdateEmploymentRequest } from "@academy/contracts";
import { audit } from "../../compliance/audit.js";
import { HttpError } from "../../errors.js";
import { updateEmployment } from "../../modules/teams/management.js";
import { reconcile } from "../../modules/teams/records.js";
import { writeHrIdentity, type IdentityValues } from "../identity.js";
import type { HrPerson } from "../source.js";
import type { CompareCtx, Item, UserRow } from "./types.js";

const FIELD_COLUMNS = {
  jobTitle: "jobTitle",
  department: "department",
  location: "location",
  employeeNumber: "employeeNumber",
  entryDate: "entryDate",
} as const;

/** One person's comparison as it goes: each step reads what the steps before it settled. */
interface PersonUpdate {
  p: HrPerson;
  userId: string;
  u: UserRow;
  change: UpdateEmploymentRequest;
  supplied: UpdateEmploymentRequest;
  message: string | null;
  identity: Partial<IdentityValues>;
  identityChanged: string[];
  /** The message after the identity check; a later manager or write problem does not change it. */
  identityProblem: string | null;
  changedFields: string[];
  action: Item["action"];
  lifecycle: "deactivate" | "reactivate" | null;
}

/** Compares one person found here and, in an apply, writes the change; then lists them. */
export async function updatePerson(ctx: CompareCtx, p: HrPerson, owned: Set<string>): Promise<void> {
  const userId = ctx.idOf.get(p.externalId);
  if (!userId) return;
  const { c } = ctx;
  const s: PersonUpdate = {
    p,
    userId,
    u: ctx.byId.get(userId)!,
    change: {},
    supplied: {},
    message: null,
    identity: {},
    identityChanged: [],
    identityProblem: null,
    changedFields: [],
    action: "unchanged", // settled by lifecycleOf before anything reads it
    lifecycle: null,
  };
  await identityValues(ctx, s);
  employmentChange(ctx, s, owned);
  lifecycleOf(ctx, s);
  if (s.identityProblem && s.lifecycle)
    ctx.items.push({
      externalId: p.externalId,
      email: p.email,
      userId,
      action: "error",
      fields: s.identityChanged,
      message: s.identityProblem,
    });
  if (ctx.write) {
    await writeUpdate(ctx, s);
    await applyLifecycle(ctx, s);
    await ctx.tx`update hr_person_links set missing = 0 where connection_id = ${c.id} and external_id = ${p.externalId}`;
  }
  if (ctx.createdHere.has(p.externalId) && s.action !== "error") return;
  ctx.items.push({
    externalId: p.externalId,
    email: p.email,
    userId,
    action: s.action,
    fields: s.changedFields,
    message: s.message,
  });
}

/** The identity values the HR system leads, which of them changed, and the identity problem, if any. */
async function identityValues(ctx: CompareCtx, s: PersonUpdate): Promise<void> {
  const { p, u, userId, identity } = s;
  for (const field of ctx.c.identityOwnedFields) {
    const value = p[field];
    if (typeof value === "string") identity[field] = value;
    else if (field === "email") s.message = "no_email";
  }
  s.identityChanged = Object.keys(identity).filter(
    (f) => identity[f as keyof IdentityValues] !== u[f as keyof IdentityValues],
  );
  if (Object.keys(identity).length) {
    const [check] = await ctx.tx<
      { problem: string | null }[]
    >`select hr_identity_problem(${userId},${identity.email ?? null}) as problem`;
    s.message ??= check!.problem;
  }
  s.identityProblem = s.message;
}

/** Compares owned employment fields and records an unknown manager when the identity is sound. */
function employmentChange(ctx: CompareCtx, s: PersonUpdate, owned: Set<string>): void {
  const { p, u, change, supplied } = s;
  for (const [field, value] of Object.entries(p.fields) as [keyof typeof FIELD_COLUMNS, string | null][]) {
    if (owned.has(field)) {
      supplied[field] = value;
      if ((value ?? null) !== (u[FIELD_COLUMNS[field]] ?? null)) change[field] = value;
    }
  }
  if (owned.has("managerId") && p.managerExternalId !== undefined) {
    const managerId = p.managerExternalId === null ? null : (ctx.idOf.get(p.managerExternalId) ?? undefined);
    if (managerId === undefined) s.message ??= "manager_not_found";
    else {
      supplied.managerId = managerId;
      if (managerId !== u.managerId) change.managerId = managerId;
    }
  }
}

/** The person's action: an identity problem, an update or nothing; leaving or coming back takes precedence. */
function lifecycleOf(ctx: CompareCtx, s: PersonUpdate): void {
  const { p, u } = s;
  const left = !p.active || (p.endDate !== null && p.endDate < ctx.day);
  const link = ctx.links.get(p.externalId);
  s.changedFields = [...Object.keys(s.change), ...s.identityChanged];
  s.action = s.identityProblem ? "error" : s.changedFields.length ? "update" : "unchanged";
  if (ctx.c.deactivate && left && !u.suspendedAt) s.action = "deactivate";
  else if (!left && u.suspendedAt && link?.suspendedByHr) s.action = "reactivate";
  s.lifecycle = s.action === "deactivate" || s.action === "reactivate" ? s.action : null;
}

/** Writes the identity and the employment; a refused write is an error, listed apart for a person leaving or back. */
async function writeUpdate(ctx: CompareCtx, s: PersonUpdate): Promise<void> {
  const { tx, tenantId, opts } = ctx;
  const { p, userId, identity, lifecycle } = s;
  try {
    if (!s.identityProblem && Object.keys(identity).length)
      await writeHrIdentity(tx, tenantId, userId, {
        values: identity,
        changedFields: s.identityChanged,
        actorId: opts.actorId ?? null,
      });
    if (Object.keys(s.supplied).length)
      await updateEmployment(tx, { tenantId, actorId: opts.actorId ?? null, userId }, s.supplied, "hr");
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    s.action = lifecycle ?? "error";
    s.message = s.identityProblem ?? err.code;
    if (lifecycle)
      ctx.items.push({
        externalId: p.externalId,
        email: p.email,
        userId,
        action: "error",
        fields: Object.keys(s.change),
        message: err.code,
      });
  }
}

/** Suspends a person who left, or reactivates one the sync had suspended, with the audit and the teams' reconcile. */
async function applyLifecycle(ctx: CompareCtx, s: PersonUpdate): Promise<void> {
  const { tx, tenantId, c } = ctx;
  const { userId } = s;
  if (s.action === "deactivate") {
    await tx`update users set suspended_at = now() where id = ${userId}`;
    await tx`update hr_person_links set suspended_by_hr = true where connection_id = ${c.id} and user_id = ${userId}`;
    await audit(tx, {
      tenantId,
      actorId: null,
      action: "user.suspended",
      target: `user:${userId}`,
      details: { via: "hr" },
    });
    await reconcile(tx, tenantId, { userId });
    ctx.suspended.push(userId);
  } else if (s.action === "reactivate") {
    await tx`update users set suspended_at = null where id = ${userId}`;
    await tx`update hr_person_links set suspended_by_hr = false where connection_id = ${c.id} and user_id = ${userId}`;
    await audit(tx, {
      tenantId,
      actorId: null,
      action: "user.reactivated",
      target: `user:${userId}`,
      details: { via: "hr" },
    });
    await reconcile(tx, tenantId, { userId });
  }
}

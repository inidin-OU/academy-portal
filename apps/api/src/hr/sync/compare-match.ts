/**
 * The comparison's first step: who each person from the HR system is here. A person is found by their link, address
 * or employee number; one not found is skipped, refused or created.
 */
import { audit } from "../../compliance/audit.js";
import { splitName } from "../identity.js";
import type { HrPerson } from "../source.js";
import type { CompareCtx, UserRow } from "./types.js";

const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1);

/**
 * Finds the person here and links them; a missing or shared employee number is refused, and one not found goes on
 * to {@link placeNewcomer}.
 */
export async function matchPerson(ctx: CompareCtx, p: HrPerson): Promise<void> {
  const { tx, tenantId, c, write, items, byId, idOf } = ctx;
  const link = ctx.links.get(p.externalId);
  if (
    !link &&
    c.matchBy === "employee_number" &&
    (!p.fields.employeeNumber || (ctx.numberCounts.get(p.fields.employeeNumber) ?? 0) > 1)
  ) {
    items.push({
      externalId: p.externalId,
      email: p.email,
      userId: null,
      action: "error",
      fields: ["employeeNumber"],
      message: p.fields.employeeNumber ? "employee_number_ambiguous" : "employee_number_missing",
    });
    return;
  }
  const found =
    (link && byId.get(link.userId)) ||
    (c.matchBy === "email"
      ? p.email
        ? ctx.byEmail.get(p.email)
        : undefined
      : p.fields.employeeNumber
        ? ctx.byNumber.get(p.fields.employeeNumber)
        : undefined);
  if (found) {
    idOf.set(p.externalId, found.id);
    if (write && !link) {
      await tx`insert into hr_person_links (tenant_id, connection_id, external_id, user_id) values (${tenantId}, ${c.id}, ${p.externalId}, ${found.id}) on conflict do nothing`;
    }
    return;
  }
  await placeNewcomer(ctx, p);
}

/**
 * A person not found here: skipped when they left or are not wanted, an error without an address, skipped when
 * their domain isn't vouched for; else created.
 */
async function placeNewcomer(ctx: CompareCtx, p: HrPerson): Promise<void> {
  const { c, day, write, items } = ctx;
  const left = !p.active || (p.endDate !== null && p.endDate < day);
  const skip = (message: string) =>
    items.push({ externalId: p.externalId, email: p.email, userId: null, action: "skip", fields: [], message });
  if (left) {
    skip("left");
    return;
  }
  if (!c.createPeople) {
    skip("not_here");
    return;
  }
  if (!p.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)) {
    items.push({
      externalId: p.externalId,
      email: p.email,
      userId: null,
      action: "error",
      fields: [],
      message: "no_email",
    });
    return;
  }
  // As with SCIM: the organisation vouches only for addresses of its proven domains.
  if (!ctx.proven.has(domainOf(p.email))) {
    skip("domain_not_proven");
    return;
  }
  const fallbackNames = splitName(p.name || p.email);
  const names = {
    firstName: p.firstName ?? (p.lastName ? "" : fallbackNames.firstName),
    lastName: p.lastName ?? fallbackNames.lastName,
  };
  const name = [names.firstName, names.lastName].join(" ").trim();
  if (!write) {
    items.push({
      externalId: p.externalId,
      email: p.email,
      userId: null,
      action: "create",
      fields: Object.keys(p.fields),
      message: null,
    });
    ctx.createdHere.add(p.externalId);
    return;
  }
  await createPerson(ctx, p, { names, name });
}

/** Creates the account and the person here, audited and linked, with their identity effects pending. */
async function createPerson(
  ctx: CompareCtx,
  p: HrPerson,
  { names, name }: { names: { firstName: string; lastName: string }; name: string },
): Promise<void> {
  const { tx, tenantId, c } = ctx;
  const [account] = await tx<{ id: string }[]>`select hr_org_account(${p.email}, ${name}) as id`;
  const [u] = await tx<UserRow[]>`
      insert into users (tenant_id, email, name, first_name, last_name, roles, account_id)
      values (${tenantId}, ${p.email}, ${name}, ${names.firstName}, ${names.lastName}, '{student}', ${account!.id})
      returning id, email, first_name, last_name, employee_number, suspended_at, job_title, department, location, entry_date::text, manager_id
    `;
  await audit(tx, {
    tenantId,
    actorId: null,
    action: "user.provisioned",
    target: `user:${u!.id}`,
    details: { via: "hr", organisation: ctx.org?.name },
  });
  await tx`insert into hr_person_links (tenant_id, connection_id, external_id, user_id) values (${tenantId}, ${c.id}, ${p.externalId}, ${u!.id})`;
  ctx.byId.set(u!.id, u!);
  ctx.idOf.set(p.externalId, u!.id);
  await tx`insert into hr_identity_pending (tenant_id,user_id,account_id,revoke_before)
      values (${tenantId},${u!.id},${account!.id},0) on conflict do nothing`;
  ctx.createdHere.add(p.externalId);
  ctx.items.push({
    externalId: p.externalId,
    email: p.email,
    userId: u!.id,
    action: "create",
    fields: Object.keys(p.fields),
    message: null,
  });
}

import type { OrganisationAudience, SignupRequest } from "@academy/contracts";
import { isUniqueViolation, withTenant, type Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import type { UserRow } from "../../auth/session.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import type { CellDirectory } from "../../cells/directory.js";
import type { Config } from "../../config.js";
import { audit } from "../../compliance/audit.js";
import { writeAge } from "../age/routes.js";
import { isKnownZone } from "../../time/valid-zone.js";
import { platformTimeZone } from "../../time/platform-zone.js";
import { acceptAtSignup } from "../organisation/contracts.js";

export interface NewOrganisation {
  slug: string;
  name: string;
  kind: SignupRequest["kind"];
  region: string;
  ownerEmail: string;
  ownerName: string;
  locale: string | null;
  /** The founder's time zone, the organisation's to begin with (ADR 0535); else the platform's. */
  timeZone?: string | null;
  /** The owner accepts the contracts for the organisation (ADR 0260); never in a single instance. */
  acceptTerms: boolean;
  /** The owner said they are 18 or over (ADR 0216). */
  ownerAdult: boolean;
  /**
   * Who it serves, as the owner answered (ADR 0485); without an answer (the console's job, older
   * requests) internal, unconfirmed until an administrator checks it.
   */
  audience?: { audience: OrganisationAudience; staffInformed: boolean };
  passwordHash: string | null;
  /** What else belongs to the organisation's making (a beta code's plan): its failure undoes the organisation. */
  made?: (tenantId: string, accountId: string | null) => Promise<void>;
}

/**
 * Creates an organisation with its owner (a global administrator and trainer), all or nothing:
 * self-service signup (`POST /v1/tenants`) and the console's platform job `organisation_create`
 * (ADR 0269) both come here. The caller has checked the region is this cell's.
 */
export async function createOrganisation(
  deps: { sql: Sql; config: Config; directory: CellDirectory; identities: IdentityDirectory },
  o: NewOrganisation,
): Promise<{ tenantId: string; user: UserRow }> {
  const { sql, config, directory, identities } = deps;
  const email = o.ownerEmail.toLowerCase();
  if (await directory.lookupSlug(o.slug))
    throw new HttpError(409, "slug_taken", "that organisation slug is already taken");
  let tenantId: string;
  const zone = o.timeZone && (await isKnownZone(sql, o.timeZone)) ? o.timeZone : platformTimeZone();
  try {
    const [row] = await sql<{ id: string }[]>`
      insert into tenants (slug, name, region, cell_id, kind, audience, time_zone)
      values (${o.slug}, ${o.name}, ${o.region}, ${directory.self.id}, ${o.kind}, ${o.audience?.audience ?? "internal"}, ${zone}) returning id
    `;
    tenantId = row!.id;
  } catch (err) {
    if (isUniqueViolation(err)) throw new HttpError(409, "slug_taken", "that organisation slug is already taken");
    throw err;
  }
  // Claim the slug globally; another cell may have taken it a moment ago.
  if (!(await directory.register({ tenantId, slug: o.slug, cellId: directory.self.id, region: o.region }))) {
    await sql`delete from tenants where id = ${tenantId}`;
    throw new HttpError(409, "slug_taken", "that organisation slug is already taken");
  }
  try {
    const user = await withTenant(sql, { tenantId }, async (tx) => {
      const [u] = await tx<UserRow[]>`
        insert into users (tenant_id, email, name, roles, locale, account_id)
        values (${tenantId}, ${email}, ${o.ownerName}, '{global_admin,trainer}', ${o.locale},
          link_org_account(${tenantId}, ${email}, ${o.ownerName}, ${o.locale}))
        returning *
      `;
      await appendEvent(tx, tenantId, "tenant.created", { tenantId, slug: o.slug, name: o.name });
      await appendEvent(
        tx,
        tenantId,
        "user.created",
        { userId: u!.id, email, roles: ["global_admin", "trainer"] },
        `users/${u!.id}`,
      );
      await audit(tx, { tenantId, actorId: u!.id, action: "tenant.created", target: `tenant:${tenantId}` });
      // The owner's answer counts as confirmed, with the statement for internal use (ADR 0485).
      if (o.audience) {
        await tx`update tenants set audience_set_at = now(), audience_set_by = ${u!.id} where id = ${tenantId}`;
        await audit(tx, {
          tenantId,
          actorId: u!.id,
          action: "organisation.audience_confirmed",
          target: `tenant:${tenantId}`,
          details: {
            to: o.audience.audience,
            ...(o.audience.audience === "internal" ? { staffInformed: o.audience.staffInformed } : {}),
          },
        });
      }
      // The owner accepts the Terms for Organisations and the data processing agreement for the new organisation (ADR 0260).
      if (o.acceptTerms)
        await acceptAtSignup(
          tx,
          { sql, config },
          { tenantId, tenantName: o.name, user: { id: u!.id, name: o.ownerName, email } },
        );
      return u!;
    });
    await identities.add(email, { tenantId, userId: user.id, cellId: directory.self.id });
    // The owner confirmed being 18 or over (ADR 0216): their own statement; the status comes at the first sign-in.
    if (o.ownerAdult && user.accountId)
      await writeAge(sql, { accountId: user.accountId, userId: null, scope: o.kind, tenantId }, { self: "18_plus" });
    // The organisation's new account (ADR 0023: its own, whatever other accounts the email has) takes the password chosen here.
    if (o.passwordHash && user.accountId)
      await sql`update accounts set password_hash = ${o.passwordHash}, password_changed_at = now() where id = ${user.accountId} and password_hash is null`;
    if (o.made) await o.made(tenantId, user.accountId);
    return { tenantId, user };
  } catch (err) {
    // All or nothing: drop the tenant if the owner could not be created.
    await sql`delete from tenants where id = ${tenantId}`;
    await directory.unregister(tenantId);
    await identities.removeTenant(tenantId);
    throw err;
  }
}

/** The organisations of this installation, without the platform's own academy for people's courses (ADR 0251). */
export async function organisationCount(sql: Sql): Promise<number> {
  const [r] = await sql<
    { n: number }[]
  >`select count(*)::int as n from tenants where id not in (select tenant_id from personal_academies)`;
  return r?.n ?? 0;
}

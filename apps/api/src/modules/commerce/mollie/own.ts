/**
 * The organisation's own Mollie account (ADR 0268, 0259): whether it may and can sell there, and how an order is
 * paid.
 */
import { routeOf } from "../../../payments/marketplace.js";
import { mollieOrganisation } from "../../../payments/marketplace-mollie.js";
import { ownProviderOf } from "../../../payments/own-providers.js";
import type { MollieContext, MolliePick } from "./common.js";

/** The helpers for selling on the organisation's own Mollie account. */
export function ownMollie(ctx: MollieContext) {
  const { sql, config, appReady } = ctx;
  /** Mollie for the organisation's own account: where the platform allows own accounts and has its Connect app. */
  const allowedOwn = async (tenantId: string) =>
    !!config.mollie && appReady() && (await routeOf(sql, tenantId)).allowed.own;
  /** Its connected account takes payments: it can sell with Mollie on its own account. */
  async function ownReady(tenantId: string): Promise<boolean> {
    if (!(await allowedOwn(tenantId))) return false;
    const org = await mollieOrganisation(sql, tenantId);
    return !!org?.profileId && !!org.status?.payments;
  }
  const ownKlarnaOf = async (tenantId: string) =>
    (await sql<{ ownKlarna: boolean }[]>`select own_klarna from organisation_payments where tenant_id = ${tenantId}`)[0]
      ?.ownKlarna ?? false;
  /**
   * How a new order on the organisation's own account is paid with Mollie: where it sells there with Mollie and
   * can.
   */
  async function ownPick(tenantId: string): Promise<Extract<MolliePick, { saleModel: "own" }> | null> {
    const [r, provider] = await Promise.all([routeOf(sql, tenantId), ownProviderOf(sql, tenantId)]);
    if (r.route !== "own" || provider !== "mollie" || !(await ownReady(tenantId))) return null;
    const org = (await mollieOrganisation(sql, tenantId))!;
    return {
      saleModel: "own",
      organizationId: org.organizationId,
      profileId: org.profileId!,
      klarna: await ownKlarnaOf(tenantId),
    };
  }
  return { allowedOwn, ownReady, ownKlarnaOf, ownPick };
}

/** The helpers for the organisation's own Mollie account. */
export type OwnMollie = ReturnType<typeof ownMollie>;

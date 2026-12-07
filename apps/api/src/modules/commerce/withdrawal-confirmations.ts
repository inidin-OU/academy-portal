import { withdrawalConfirmationsApply, withdrawalConfirmationsRequired } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";

/**
 * The two withdrawal confirmations before buying digital content (ADR 0285), by organisation: its
 * seat as given (else its marketplace seller's country), its choice, and what follows from them.
 */
export interface WithdrawalConfirmations {
  seatCountry: string | null;
  /** The country in the organisation's marketplace seller's data, which stands in for a seat not given. */
  sellerCountry: string | null;
  effectiveSeatCountry: string | null;
  chosen: boolean;
  required: boolean;
  apply: boolean;
}

/** Read inside the organisation's tenant scope; an organisation without a profile row gets the defaults. */
export async function confirmationsOf(tx: Tx): Promise<WithdrawalConfirmations> {
  const [row] = await tx<{ seatCountry: string | null; chosen: boolean | null; sellerCountry: string | null }[]>`
    select p.seat_country, p.withdrawal_confirmations as chosen, s.country as seller_country
    from tenants t
      left join organisation_profiles p on p.tenant_id = t.id
      left join marketplace_sellers s on s.tenant_id = t.id
    where t.id = current_setting('app.tenant_id')::uuid`;
  const seatCountry = row?.seatCountry ?? null;
  const effectiveSeatCountry = seatCountry ?? row?.sellerCountry ?? null;
  const chosen = row?.chosen ?? true;
  return {
    seatCountry,
    sellerCountry: row?.sellerCountry ?? null,
    effectiveSeatCountry,
    chosen,
    required: withdrawalConfirmationsRequired(effectiveSeatCountry),
    apply: withdrawalConfirmationsApply(effectiveSeatCountry, chosen),
  };
}

export const organisationConfirmations = (sql: Sql, tenantId: string) => withTenant(sql, { tenantId }, confirmationsOf);

/**
 * The buyer's statements for digital content, checked before anything is booked: the waiver (the
 * express consent), and with two confirmations also the acknowledgement that the right of
 * withdrawal is lost. Returns whether both were given in two steps.
 */
export function contentStatements(
  twoStep: boolean,
  given: { waiver?: boolean | undefined; waiverAcknowledged?: boolean | undefined },
): boolean {
  if (!given.waiver || (twoStep && !given.waiverAcknowledged))
    throw new HttpError(
      400,
      "waiver_required",
      twoStep
        ? "consent expressly to supply starting before the 14-day withdrawal period ends, and acknowledge that you lose your right of withdrawal once it begins"
        : "agree that access starts at once and that your right of withdrawal ends with it",
    );
  return twoStep;
}

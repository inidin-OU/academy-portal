import { createHash, randomBytes } from "node:crypto";
import type { z } from "zod";
import type { OrganisationAudience, SignupRequest } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import type { Config } from "../../config.js";
import type { CellDirectory } from "../../cells/directory.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import { betaCodeRequired, giveBetaPlan, releaseBetaCode } from "../../auth/beta-codes.js";
import { loadSettings } from "../../auth/platform.js";
import { renderMail } from "../../mail/templates.js";
import { createOrganisation } from "./organisations.js";

/*
 * An organisation's sign-up while it waits for the confirmed email (ADR 0422, migrations 0453 and
 * 0463), shared by the link of the email (`POST /v1/tenants/confirm`) and by the platform team's
 * jobs on it (ADR 0453: resend, extend, activate, reject). One path makes the organisation, whoever
 * claimed the request.
 */

/** The sign-up link's token: only its hash is kept, as for auth_tokens. */
export const signupTokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

/** A new one-time token; it starts with the cell id, so a link opened against another cell is routed. */
export const newSignupToken = (cellId: string) => `${cellId}.${randomBytes(32).toString("base64url")}`;

/** The form as the request keeps it, without the password (its hash apart). */
export interface SignupHeld {
  tenantSlug: string;
  tenantName: string;
  ownerName: string;
  kind: z.output<typeof SignupRequest>["kind"];
  region: string;
  locale: z.output<typeof SignupRequest>["locale"] | null;
  /** The founder's time zone as the browser sent it (ADR 0535); requests from before have none. */
  timeZone?: string | null;
  acceptTerms: boolean;
  ownerAdult: boolean;
  /** Who it serves (ADR 0485); requests from before the question have none and start internal, to be checked once. */
  audience?: OrganisationAudience;
  staffInformed?: boolean;
}

/** The owner's answers as the request keeps them: contracts, age and whom the organisation serves (ADR 0485). */
export const signupAnswers = (body: z.output<typeof SignupRequest>) => ({
  acceptTerms: body.acceptTerms ?? false,
  ownerAdult: body.ownerAdult ?? false,
  audience: body.audience,
  staffInformed: body.staffInformed ?? false,
  // The founder's time zone, the organisation's to begin with (ADR 0535).
  timeZone: body.timeZone ?? null,
});

/** A request claimed for making its organisation (claimed_at set, once). */
export interface ClaimedSignup {
  id: string;
  email: string;
  request: SignupHeld;
  passwordHash: string | null;
  betaCode: string | null;
}

/** The sign-up's email with its link: the same at sign-up and when the platform team sends it again. */
export function signupMail(
  config: Pick<Config, "webUrl">,
  email: string,
  request: Pick<SignupHeld, "ownerName" | "tenantName" | "locale">,
  token: string,
) {
  const link = `${config.webUrl}/signup/confirm#token=${encodeURIComponent(token)}`;
  return renderMail("organisation_confirm", request.locale ?? null, email, {
    name: request.ownerName || email,
    organisation: request.tenantName,
    link,
  });
}

/** Requests whose time ran out go, and their beta codes come back unless one already opened an organisation. */
export async function dropExpiredSignups(sql: Sql): Promise<void> {
  const gone = await sql<
    { betaCode: string | null }[]
  >`delete from organisation_signups where expires_at <= now() returning beta_code`;
  for (const g of gone) if (g.betaCode) await releaseBetaCode(sql, g.betaCode, { unlessOpened: true });
}

/**
 * Makes the claimed request's organisation, its owner and the beta code's plan, then deletes the
 * request and marks the owner's address as confirmed: by the link, or by the platform team after
 * checking the person (ADR 0453; the job's audit entry says so). Should the organisation not come
 * about (the slug was taken in between), the request goes and its beta code comes back.
 *
 * During the closed beta (ADR 0401) a request without a code opens nothing by its link: it was made
 * before the beta began, and the person signs up again with a code. Only the platform team may still
 * activate it (`byPlatformTeam`); `byTeam` is what its job records then.
 */
export async function openClaimedSignup(
  deps: { sql: Sql; config: Config; directory: CellDirectory; identities: IdentityDirectory },
  pending: ClaimedSignup,
  byPlatformTeam = false,
): Promise<Awaited<ReturnType<typeof createOrganisation>> & { byTeam: TeamActivation }> {
  const { sql } = deps;
  const r = pending.request;
  const withoutCode = !pending.betaCode && (await loadSettings(sql, deps.config.allowSignup)).betaMode;
  if (withoutCode && !byPlatformTeam) {
    await sql`delete from organisation_signups where id = ${pending.id}`;
    throw betaCodeRequired();
  }
  let made: Awaited<ReturnType<typeof createOrganisation>>;
  try {
    made = await createOrganisation(deps, {
      slug: r.tenantSlug,
      name: r.tenantName,
      kind: r.kind,
      region: r.region,
      ownerEmail: pending.email,
      ownerName: r.ownerName,
      locale: r.locale ?? null,
      timeZone: r.timeZone ?? null,
      acceptTerms: r.acceptTerms,
      ownerAdult: r.ownerAdult,
      ...(r.audience ? { audience: { audience: r.audience, staffInformed: r.staffInformed ?? false } } : {}),
      passwordHash: pending.passwordHash,
      // The code's plan, Enterprise unless the team chose another (ADR 0408): part of the organisation's
      // making, so a failure here leaves neither the organisation nor a spent code.
      ...(pending.betaCode
        ? {
            made: (tenantId: string, accountId: string | null) =>
              giveBetaPlan(sql, pending.betaCode!, { tenantId, accountId }),
          }
        : {}),
    });
  } catch (err) {
    if (pending.betaCode) await releaseBetaCode(sql, pending.betaCode);
    await sql`delete from organisation_signups where id = ${pending.id}`;
    throw err;
  }
  await sql`delete from organisation_signups where id = ${pending.id}`;
  if (made.user.accountId)
    await sql`update accounts set email_verified_at = coalesce(email_verified_at, now()) where id = ${made.user.accountId}`;
  return { ...made, byTeam: { emailConfirmedBy: "platform_team", ...(withoutCode ? { withoutBetaCode: true } : {}) } };
}

/** What the platform team's activation notes in the organisation's audit trail (ADR 0453, 0401). */
export interface TeamActivation {
  emailConfirmedBy: "platform_team";
  /** A request without a beta code, opened during the closed beta. */
  withoutBetaCode?: true;
}

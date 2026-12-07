/** Resolves platform sign-in settings from the operator configuration and stored policy. */
import { operatorSettings } from "../operator/operator.js";
import type { PlatformSettings } from "@academy/contracts";
import type { Sql } from "../db/client.js";

/** Defaults until a platform administrator changes them. */
export function defaultSettings(allowSignup: boolean): PlatformSettings {
  return {
    signupOrganisations: allowSignup,
    signupStudents: true,
    magicLink: true,
    passkeys: true,
    oauth: { google: true, microsoft: true, github: true },
    // Two-step sign-in for administrators is the rule unless the platform switches it off.
    twoFactorForAdmins: true,
    orgSignIn: true,
    minorAssessment: true,
    betaMode: false,
  };
}

/** Read the signup and sign-in policy for this deployment. */
export async function loadSettings(sql: Sql, allowSignup: boolean): Promise<PlatformSettings> {
  const rows = await sql<{ key: string; value: unknown }[]>`select key, value from platform_settings`;
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const d = defaultSettings(allowSignup);
  // A single instance (ADR 0269): the console creates its one organisation, and nobody signs up on the platform outside it.
  const single = (await operatorSettings(sql)).operationMode === "single";
  // The closed beta (ADR 0401) opens both signups, each only with a beta code; a single instance has none.
  const beta = !single && stored.betaMode === true;
  return {
    signupOrganisations:
      !single &&
      (beta || (typeof stored.signupOrganisations === "boolean" ? stored.signupOrganisations : d.signupOrganisations)),
    signupStudents:
      !single && (beta || (typeof stored.signupStudents === "boolean" ? stored.signupStudents : d.signupStudents)),
    magicLink: typeof stored.magicLink === "boolean" ? stored.magicLink : d.magicLink,
    passkeys: typeof stored.passkeys === "boolean" ? stored.passkeys : d.passkeys,
    oauth: { ...d.oauth, ...(stored.oauth as Partial<PlatformSettings["oauth"]> | undefined) },
    twoFactorForAdmins:
      typeof stored.twoFactorForAdmins === "boolean" ? stored.twoFactorForAdmins : d.twoFactorForAdmins,
    orgSignIn: typeof stored.orgSignIn === "boolean" ? stored.orgSignIn : d.orgSignIn,
    minorAssessment: typeof stored.minorAssessment === "boolean" ? stored.minorAssessment : d.minorAssessment,
    betaMode: beta,
  };
}

import type { AuthMethods } from "@academy/contracts";
import type { loadSettings } from "./platform.js";
import type { OAuthClients } from "./oauth.js";

/**
 * How people can sign in: what is configured, narrowed by the platform settings. With a docs site, the
 * sign-in page links to its page on signing in (help audit H14, ADR 0498).
 */
export function signInMethods(
  s: Awaited<ReturnType<typeof loadSettings>>,
  oauth: OAuthClients,
  devLogin: boolean,
  docsSite: string | null | undefined,
): AuthMethods {
  return {
    password: true,
    magicLink: s.magicLink,
    passkeys: s.passkeys,
    signup: s.signupOrganisations,
    studentSignup: s.signupStudents,
    betaCode: s.betaMode,
    companySignIn: s.orgSignIn,
    oauth: oauth.enabled().filter((p) => s.oauth[p]),
    devLogin,
    signInHelp: docsSite ? `${docsSite}/en/learn/sign-in/` : null,
  };
}

import type { AuthMethods } from "@academy/contracts";

/**
 * Which ways to sign up the platform offers (the page "Create an account"): a student account when
 * students may sign up, an organisation's account unless organisations may not. Without an answer from
 * the server both are shown; each sign-up is checked there anyway.
 */
export function accountChoices(methods: Pick<AuthMethods, "signup" | "studentSignup"> | null): {
  student: boolean;
  organisation: boolean;
} {
  if (!methods) return { student: true, organisation: true };
  return { student: methods.studentSignup === true, organisation: methods.signup !== false };
}

/** Whether the sign-in page offers "Create an account": not on an organisation's own sign-in (?org=), and only with a way open. */
export function offersNewAccount(methods: Pick<AuthMethods, "signup" | "studentSignup"> | null, org: boolean): boolean {
  if (org) return false;
  const ways = accountChoices(methods);
  return ways.student || ways.organisation;
}

/** What the company sign-in parts share: the empty "add a connection" form and the feedback runner's shape. */
import type { SsoProvider } from "@academy/contracts";

/** The "add a connection" form at the start, and again after a connection was added (cancelling keeps what was typed). */
export const emptyForm = {
  provider: "microsoft" as SsoProvider,
  name: "",
  directoryId: "",
  issuer: "",
  clientId: "",
  clientSecret: "",
  secretExpiresAt: "",
  samlMetadata: "",
  samlEmailAttribute: "email",
  samlNameAttribute: "displayName",
};

/** The values of the "add a connection" form, one per field across all providers. */
export type SignInForm = typeof emptyForm;

/** The panel's feedback runner: runs a call and shows its notice, or its error, on the page. */
export type SignInRun = (fn: () => Promise<string | void>) => Promise<void>;

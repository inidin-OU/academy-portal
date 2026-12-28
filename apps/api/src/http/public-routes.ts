// The API's open routes: the few that answer without a session, each with the reason it stays open (ADR 0337).
import { routeKey } from "../modules/mcp/coverage.js";

/**
 * The only routes of the API that answer without a session (ADR 0337). The rule: what is open to
 * everyone is the website, the documentation and what the law requires
 * to be public; everything else in the portal needs signing in, always.
 *
 * Each entry says why it stays open. Four kinds:
 * - `sign-in`: the way in (signing in, registering, resetting a password, invitations, the sign-in
 *   page's look and where to sign in) and the maintenance state the sign-in page shows;
 * - `legal`: what has to be reachable before signing in (the published legal texts, the operator's
 *   details, the source offer of AGPLv3 section 13, the security contact, the unsubscribe link);
 * - `machine`: protocol endpoints other systems call with their own credential, signature or
 *   one-time ticket (OAuth, OIDC, LTI, cmi5, MCP, provider webhooks and returns, calendar apps,
 *   lab nodes, git clients, Open Badges checks); none is a page for people;
 * - `socket`: WebSockets, whose first frame carries the session or a ticket from a signed-in call.
 *
 * `test/signed-in-only.test.ts` asks every registered route without a session: anything not listed
 * here has to answer 401. A new route without sign-in fails it until it is listed here, with its reason.
 * Machine endpoints that answer 401 without their own credential (SCIM, the integration API, the
 * connector, xAPI apart from its `about`, MCP's POST) need no entry.
 */
export type OpenKind = "sign-in" | "legal" | "machine" | "socket";
export interface OpenRoute {
  /** "METHOD /path/{}" as `routeKey` writes it; a wildcard route keeps its `*`. */
  key: string;
  kind: OpenKind;
  reason: string;
}

const open = (kind: OpenKind, reason: string, ...routes: string[]): OpenRoute[] =>
  routes.map((r) => {
    const [method, path] = r.split(" ");
    return { key: routeKey(method!, path!), kind, reason };
  });

/** Every open route with its kind and reason; signed-in-only.test.ts asks all others for 401. */
export const OPEN_ROUTES: readonly OpenRoute[] = [
  ...open("machine", "health checks for the server's monitoring", "GET /healthz", "GET /scorm/healthz"),
  ...open(
    "machine",
    "the release check: nginx answers it only to this machine and the admin console (deploy/update.sh, readyz_access)",
    "GET /readyz",
  ),
  ...open(
    "sign-in",
    "whether a maintenance window locks the portal, for the maintenance and sign-in pages (ADR 0284)",
    "GET /v1/public/maintenance",
  ),

  // The way in.
  ...open(
    "sign-in",
    "registering an organisation and confirming its owner's address (ADR 0422)",
    "POST /v1/tenants",
    "POST /v1/tenants/confirm",
  ),
  ...open(
    "sign-in",
    "registering a platform account and confirming its address",
    "POST /v1/accounts",
    "POST /v1/accounts/confirm",
  ),
  ...open(
    "sign-in",
    "taking back the deletion of one's own account from the confirmation email, within 48 hours",
    "POST /v1/accounts/deletion/cancel",
  ),
  ...open("sign-in", "the development sign-in; answers 404 outside development and tests", "POST /v1/auth/dev-login"),
  ...open(
    "sign-in",
    "signing in: the ways offered, password, sign-in link, password reset, second step, passkey",
    "GET /v1/auth/methods",
    "POST /v1/auth/login",
    "POST /v1/auth/magic-link",
    "POST /v1/auth/magic-link/verify",
    "POST /v1/auth/password-reset",
    "POST /v1/auth/password-reset/confirm",
    "POST /v1/auth/mfa/verify",
    "POST /v1/auth/passkey/options",
    "POST /v1/auth/passkey/verify",
  ),
  ...open(
    "sign-in",
    "accepting an invitation, which sets up the person's sign-in",
    "GET /v1/auth/invite",
    "POST /v1/auth/invite/accept",
  ),
  ...open(
    "sign-in",
    "signing in with Google, Microsoft or Apple (OAuth start and return)",
    "GET /v1/auth/oauth/:provider/start",
    "GET /v1/auth/oauth/:provider/callback",
  ),
  ...open(
    "sign-in",
    "an organisation's company sign-in (SAML and OIDC: discovery, start, return, metadata for the identity provider)",
    "GET /v1/auth/saml/:id/metadata",
    "GET /v1/auth/saml/:id/start",
    "GET /v1/auth/saml/:id/test-start",
    "POST /v1/auth/saml/:id/acs",
    "GET /v1/auth/sso/discover",
    "GET /v1/auth/sso/:id/start",
    "GET /v1/auth/sso/callback",
  ),
  ...open(
    "sign-in",
    "signing in inside Microsoft Teams: the tab's page, its Teams library and the Teams sign-in",
    "GET /v1/teams/tab",
    "GET /v1/teams/teams.js",
    "POST /v1/auth/teams/session",
  ),
  ...open(
    "sign-in",
    "an organisation's sign-in page: its sign-in options and its look (name, colours, logo); no courses, people or other content",
    "GET /v1/public/orgs/:slug/sign-in",
    "GET /v1/public/orgs/:slug/branding",
    "GET /v1/logos/*",
  ),
  ...open(
    "sign-in",
    "which portal and cell a sign-in belongs to (organisations' own portal domains, data residency)",
    "GET /v1/portal/context",
    "GET /v1/portal/probe",
    "POST /v1/portal/redeem",
    "GET /v1/cells",
    "GET /v1/cells/route",
  ),
  ...open(
    "sign-in",
    "the contracts an organisation accepts when it registers (Terms for Organisations, data processing agreement)",
    "GET /v1/public/contracts/:kind",
  ),

  // What has to be reachable before signing in.
  ...open(
    "legal",
    "the operator's details (imprint: e-Commerce Directive Art. 5, DSA Art. 11–12) and logo for the sign-in pages",
    "GET /v1/public/operator",
    "GET /v1/public/operator/logo",
  ),
  ...open(
    "legal",
    "the published legal texts, which registration links before anyone has an account (GDPR Art. 13, terms before the contract)",
    "GET /v1/legal",
    "GET /v1/legal/:doc/text",
  ),
  ...open("legal", "the source of the running version (AGPLv3 section 13)", "GET /v1/source"),
  ...open("legal", "the contact for security reports (RFC 9116)", "GET /v1/security.txt"),
  ...open(
    "legal",
    "the unsubscribe link of promotional emails, opened by the person or their mail program (ePrivacy Art. 13(2), ADR 0297)",
    "GET /v1/unsubscribe/:token",
    "POST /v1/unsubscribe/:token",
  ),

  // Other systems, with their own credential.
  ...open(
    "machine",
    "OAuth 2.1 and OIDC for MCP clients and automations: discovery, keys, client registration, authorisation, revocation, tokens",
    "GET /.well-known/oauth-authorization-server",
    "GET /.well-known/openid-configuration",
    "GET /.well-known/oauth-protected-resource",
    "GET /.well-known/oauth-protected-resource/v1/mcp",
    "GET /.well-known/jwks.json",
    "POST /v1/oauth/register",
    "GET /v1/oauth/authorize",
    "POST /v1/oauth/revoke",
    "POST /v1/integration-oauth/token",
  ),
  ...open(
    "machine",
    "a ticket's attachment opened from the admin console: a link the console signed (HMAC, five minutes), checked before anything is read (ADR 0457)",
    "GET /v1/ticket-files/:fileId",
  ),
  ...open(
    "machine",
    "the learning app's verified app links, which the web app serves as assetlinks.json and apple-app-site-association for the phone's system (ADR 0343)",
    "GET /v1/oauth/app-links",
  ),
  ...open(
    "machine",
    "after a move to another domain, the web app's origins that may use the passkeys made before, which the web app serves as the old host's /.well-known/webauthn for the browser (WebAuthn related origins, ADR 0501); 404 without a move",
    "GET /v1/auth/passkey/related-origins",
  ),
  ...open(
    "machine",
    "the public keys the learning app checks the signed model catalog with, like any JWKS: public keys only (ADR 0378)",
    "GET /v1/companion/models/catalog-keys",
  ),
  ...open(
    "machine",
    "the learning app claims a pairing code with its device key (DPoP); the code comes from a signed-in person's devices page (ADR 0363)",
    "POST /v1/devices/pairings/claim",
  ),
  ...open(
    "machine",
    "the MCP endpoint answers other methods than POST with 405; POST needs a token",
    "GET /v1/mcp",
    "DELETE /v1/mcp",
  ),
  ...open(
    "machine",
    "LTI 1.3, cmi5 and learning tools: the platforms' and tools' own handshakes, signed by them",
    "GET /v1/lti/login",
    "POST /v1/lti/login",
    // A registration's own login address.
    "GET /v1/lti/r/:registrationId/login",
    "POST /v1/lti/r/:registrationId/login",
    "POST /v1/lti/launch",
    "GET /v1/cmi5/launch",
    // The launch page's one-time ticket for its session.
    "POST /v1/launch/redeem",
    // A launch page waiting for "is this you?" (ADR 0429, point 8): the request's id is its secret.
    "POST /v1/lms/link-requests/:id/status",
    "GET /v1/learning-standards/start",
    "GET /v1/learning-standards/authorize",
    "POST /v1/learning-standards/authorize",
    "POST /v1/learning-standards/token",
    "POST /v1/learning-standards/lineitems/:id/scores",
    "POST /v1/learning-standards/fetch/:ticket",
  ),
  ...open(
    "machine",
    "a package's LRS tells which xAPI version it speaks without a token (xAPI 1.0.3, 2.8): nothing else",
    "GET /v1/learning-standards/xapi/about",
  ),
  ...open(
    "machine",
    "the content host turns a one-time ticket from a signed-in launch into its media cookie (ADR 0337)",
    "GET /scorm/media-session",
  ),
  ...open(
    "machine",
    "the lab preview's empty frame on the content host: holds no data, writes what the signed-in page posts to it",
    "GET /scorm/lab-preview",
  ),
  ...open(
    "machine",
    "Open Badges 3.0: the issuer's profile with its key and the achievement a credential names, for the software that checks it (no personal data)",
    "GET /v1/badges/issuers/:tenantId",
    "GET /v1/badges/achievements/:courseId",
  ),
  ...open(
    "machine",
    "payment providers' webhooks (signed) and the buyer's browser back from a provider's checkout or consent screen",
    "GET /v1/payments/mollie/oauth",
    "POST /v1/payments/mollie/webhook/:orderId",
    "POST /v1/payments/mollie/offer-webhook/:tenantId/:purchaseId",
    "GET /v1/payments/mangopay/webhook",
    "POST /v1/payments/adyen/webhook",
    "POST /v1/payments/adyen/own/:tenantId/webhook",
    "POST /v1/payments/adyen/platform-webhook",
    "GET /v1/payments/viva/webhook",
    "POST /v1/payments/viva/webhook",
    "GET /v1/payments/viva/isv-webhook",
    "POST /v1/payments/viva/isv-webhook",
    "GET /v1/payments/viva/return",
    "GET /v1/payments/viva/failed",
    "GET /v1/payments/viva/own/:tenantId/webhook",
    "POST /v1/payments/viva/own/:tenantId/webhook",
    "GET /v1/payments/viva/own/:tenantId/return",
    "GET /v1/payments/viva/own/:tenantId/failed",
    "POST /v1/payments/stripe/webhook",
    "POST /v1/payments/stripe/connect-webhook",
    "POST /v1/payments/stripe/webhook/:tenantId",
  ),
  ...open(
    "machine",
    "the avatar vendors' and the media server's webhooks (signed)",
    "POST /v1/integrations/heygen/webhook/:tenantId",
    "POST /v1/integrations/synthesia/webhook/:tenantId",
    "POST /v1/livekit/webhook",
  ),
  ...open(
    "machine",
    "HR systems and Slack back from their consent screen (OAuth return with state)",
    "GET /v1/hr/oauth/callback",
    "GET /v1/slack/oauth/callback",
  ),
  ...open(
    "machine",
    "change notifications of knowledge sources (Microsoft Graph and others), checked against the subscription",
    "POST /v1/connector-hooks/:sourceId",
  ),
  ...open(
    "machine",
    "a person's calendar feed for their calendar app: a secret they made, can renew and remove (ADR 0091)",
    "GET /v1/calendar/feed/:tenant/:file",
  ),
  ...open(
    "machine",
    "lab nodes: joining with their join token (ADR 0182, 0213; they install from their own repository, ADR 0497)",
    "POST /v1/lab-nodes/join",
  ),
  ...open(
    "machine",
    "git clients over Smart HTTP, with a Git token (ADR 0188)",
    "GET /git/:owner/:repo/info/refs",
    "POST /git/:owner/:repo/git-upload-pack",
    "POST /git/:owner/:repo/git-receive-pack",
  ),

  // The pages' own errors (central logging, ADR 0669).
  ...open(
    "machine",
    "the browser reports the portal's own uncaught errors, also those of the sign-in page before anyone signed in: write-only, it answers nothing and changes nothing, masked, limited per address and for everyone together",
    "POST /v1/client-errors",
  ),

  // WebSockets: the first frame carries the session or a ticket.
  ...open(
    "socket",
    "WebSocket: the first frame carries the session or a ticket from a signed-in call",
    "GET /v1/realtime",
    "GET /v1/collab/:docId",
    "GET /v1/creative/text/socket",
    "GET /v1/lab-terminal",
    "GET /v1/lab-session-shell",
  ),
];

/** The entry that keeps this route open, if any. */
export const openRouteOf = (method: string, url: string): OpenRoute | undefined => {
  const key = routeKey(method, url);
  return OPEN_ROUTES.find((r) => r.key === key);
};

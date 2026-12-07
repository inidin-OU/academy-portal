/**
 * The documents clients read before they sign in: the authorization server's and the protected resource's
 * metadata (RFC 8414, RFC 9728), and the learning app's verified app links.
 */
import type { FastifyInstance } from "fastify";
import { DEVICE_PAIRING_GRANT, LEARNING_APP_PAIR_PATH, OAUTH_SCOPES, TOKEN_EXCHANGE_GRANT } from "@academy/contracts";
import type { OAuthContext } from "./context.js";

/** The authorization server's metadata under both well-known names, then the protected resource's. */
export function registerMetadata(app: FastifyInstance, { issuer, mcpUrl }: OAuthContext) {
  const metadata = {
    issuer,
    authorization_endpoint: `${issuer}/v1/oauth/authorize`,
    token_endpoint: `${issuer}/v1/oauth/token`,
    registration_endpoint: `${issuer}/v1/oauth/register`,
    revocation_endpoint: `${issuer}/v1/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token", DEVICE_PAIRING_GRANT, TOKEN_EXCHANGE_GRANT],
    code_challenge_methods_supported: ["S256"],
    // Paired devices of the learning app (ADR 0363): their tokens are bound to the device's key.
    dpop_signing_alg_values_supported: ["ES256"],
    device_pairing_claim_endpoint: `${issuer}/v1/devices/pairings/claim`,
    // Every answer to the redirect address names us (RFC 9207), errors too: a client checks it always.
    authorization_response_iss_parameter_supported: true,
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [...OAUTH_SCOPES],
  };
  app.get("/.well-known/oauth-authorization-server", async () => metadata);
  app.get("/.well-known/openid-configuration", async () => metadata);

  const resource = {
    resource: mcpUrl,
    authorization_servers: [issuer],
    bearer_methods_supported: ["header"],
    scopes_supported: [...OAUTH_SCOPES],
    resource_name: "Academy",
    dpop_signing_alg_values_supported: ["ES256"],
  };
  app.get("/.well-known/oauth-protected-resource", async () => resource);
  app.get("/.well-known/oauth-protected-resource/v1/mcp", async () => resource);
}

/** The learning app's verified app links, as the web app serves them. */
export function registerAppLinks(app: FastifyInstance, { config }: OAuthContext) {
  /**
   * What the web app serves as /.well-known/assetlinks.json (Android) and apple-app-site-association
   * (iOS), so that the phone opens the sign-in's answer only in the real app (ADR 0343). Empty when
   * the installation names no app.
   */
  app.get("/v1/oauth/app-links", async (_req, reply) => {
    const { androidPackage, androidCertSha256, iosAppIds } = config.learningApp;
    const android =
      androidPackage && androidCertSha256.length
        ? [
            {
              relation: ["delegate_permission/common.handle_all_urls"],
              target: {
                namespace: "android_app",
                package_name: androidPackage,
                sha256_cert_fingerprints: androidCertSha256,
              },
            },
          ]
        : [];
    const apple = {
      applinks: {
        apps: [],
        // The pairing link (ADR 0363); the app has no browser sign-in any more (ADR 0387).
        details: iosAppIds.length
          ? [{ appIDs: iosAppIds, components: [{ "/": LEARNING_APP_PAIR_PATH }], paths: [LEARNING_APP_PAIR_PATH] }]
          : [],
      },
      // The app's passkeys and sign-in in ASWebAuthenticationSession for this domain (ADR 0348).
      webcredentials: { apps: iosAppIds },
    };
    return reply.header("cache-control", "public, max-age=3600").send({ android, apple });
  });
}

/**
 * The signature algorithms every token check takes, in one place (post-quantum plan: 2b ADR 0622, 2c ADR 0623).
 * Every jwtVerify names one of these lists (test/jwt-algorithms.test.ts fails on one that doesn't, or that writes
 * its own literal list): the key set alone must never decide, so a token can't pick "none", an HMAC with a public
 * key as its secret, or an algorithm we never meant to take. New algorithms (ML-DSA once the JOSE registry and the
 * identity providers have it) are added here; the sign-in providers' list is also a setting
 * (OIDC_ID_TOKEN_ALGORITHMS), so an installation can narrow it or take a new one without a release.
 */

/** Every asymmetric JOSE algorithm a sign-in provider may be allowed: never HS* and never none. */
export const ASYMMETRIC_JWT_ALGORITHMS = [
  "RS256",
  "RS384",
  "RS512",
  "PS256",
  "PS384",
  "PS512",
  "ES256",
  "ES384",
  "ES512",
  "EdDSA",
  "Ed25519",
  "ML-DSA-44",
  "ML-DSA-65",
  "ML-DSA-87",
] as const;

/** What an OpenID provider's id_token may be signed with by default: asymmetric only, never HS* or none. */
export const OIDC_ID_TOKEN_ALGORITHMS = [
  "RS256",
  "RS384",
  "RS512",
  "PS256",
  "PS384",
  "PS512",
  "ES256",
  "ES384",
  "ES512",
  "EdDSA",
];

/** Microsoft's tokens (Entra ID and the Bot Framework): RS256 only, as their key sets publish. */
export const MICROSOFT_TOKEN_ALGORITHMS = ["RS256"];

/** LTI 1.3 (IMS Security Framework): platforms' id_tokens and tools' client assertions are RS256. */
export const LTI_TOKEN_ALGORITHMS = ["RS256"];

/** DPoP proofs from our own apps (RFC 9449): their device keys are P-256. */
export const DPOP_PROOF_ALGORITHMS = ["ES256"];

/** LiveKit's webhook tokens: signed with the shared API secret, the one place an HMAC is right. */
export const LIVEKIT_WEBHOOK_ALGORITHMS = ["HS256"];

/**
 * The OIDC_ID_TOKEN_ALGORITHMS setting read: a comma-separated list of asymmetric algorithms, or the default when
 * unset. An HS* algorithm, none or a name not in ASYMMETRIC_JWT_ALGORITHMS stops the start with a clear message.
 */
export function oidcIdTokenAlgorithms(setting: string | undefined): string[] {
  const names = (setting ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!names.length) return [...OIDC_ID_TOKEN_ALGORITHMS];
  const known: readonly string[] = ASYMMETRIC_JWT_ALGORITHMS;
  const wrong = names.filter((n) => !known.includes(n));
  if (wrong.length)
    throw new Error(
      `OIDC_ID_TOKEN_ALGORITHMS: ${wrong.join(", ")} can't be allowed (only asymmetric algorithms: ${known.join(", ")})`,
    );
  return [...new Set(names)];
}

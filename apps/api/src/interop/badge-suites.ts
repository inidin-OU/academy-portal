/**
 * The cryptosuites Open Badges are signed with (post-quantum plan, package 2c, H5; ADR 0623). Every issuer key and
 * every credential records its suite (badge_issuer_keys.suite, badges.suite), and verification picks the suite by
 * that record, never by what a token's header asks for. A future suite (ML-DSA, once the W3C has one) is added here
 * beside the first; credentials signed before stay verifiable with theirs. An unknown suite is refused.
 */
import { exportJWK, generateKeyPair, importJWK, type JWK } from "jose";

/** One way of signing a credential: the JOSE algorithm and how a key of it is made and read. */
export interface BadgeSuite {
  /** The name stored with the key and the credential. */
  id: string;
  /** The JOSE `alg` the credential's header carries; the only one the verifier accepts for this suite. */
  alg: string;
  /** A new key pair: the public JWK (published) and the private JWK (sealed). */
  generate(): Promise<{ publicJwk: JWK; privateJwk: JWK }>;
  /** Reads a stored JWK of this suite. */
  importKey(jwk: JWK): Promise<CryptoKey>;
}

/** VC-JOSE with Ed25519 (EdDSA): every credential issued so far. */
const EDDSA_ED25519: BadgeSuite = {
  id: "jose-eddsa-ed25519",
  alg: "EdDSA",
  async generate() {
    const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });
    return { publicJwk: await exportJWK(publicKey), privateJwk: await exportJWK(privateKey) };
  },
  importKey: async (jwk) => (await importJWK(jwk, "EdDSA")) as CryptoKey,
};

/** Every suite this release can verify, by its stored name. */
export const BADGE_SUITES: Readonly<Record<string, BadgeSuite>> = { [EDDSA_ED25519.id]: EDDSA_ED25519 };

/** The suite new credentials are signed with. */
export const CURRENT_BADGE_SUITE = EDDSA_ED25519.id;

/** The suite of a stored name; null for one this release doesn't know (the credential is then refused). */
export const badgeSuite = (id: string | null | undefined): BadgeSuite | null =>
  id && Object.hasOwn(BADGE_SUITES, id) ? BADGE_SUITES[id]! : null;

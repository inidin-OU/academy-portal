import { exportJWK, generateKeyPair, importJWK, type JWK } from "jose";
import { platformAudit } from "../auth/platform.js";
import type { Sql } from "../db/client.js";
import type { PlatformKms } from "../crypto/kms.js";

type PrivateKey = Awaited<ReturnType<typeof importJWK>>;

/**
 * The tool's RSA signing key (LTI 1.3 requires RS256). Generated on first use
 * and shared by every API node through the database; the private half is
 * stored sealed by the platform KMS. Rotation:
 * a platform job the console asks for (`lti_tool_key_rotate`, with the staff
 * member named) inserts a new key; the old ones stay in the JWKS until platforms
 * have refreshed. Every key's making is in the platform's audit log. A node
 * picks a newer key up within ten minutes.
 */
const RELOAD_MS = 10 * 60_000;

export class ToolKeys {
  private current?: Promise<{ kid: string; key: PrivateKey }>;
  private loadedAt = 0;

  constructor(
    private readonly sql: Sql,
    private readonly kms: PlatformKms,
  ) {}

  signingKey(): Promise<{ kid: string; key: PrivateKey }> {
    if (this.current && Date.now() - this.loadedAt > RELOAD_MS) this.current = undefined;
    if (!this.current) this.loadedAt = Date.now();
    this.current ??= this.load().catch((err) => {
      this.current = undefined;
      throw err;
    });
    return this.current;
  }

  private async load() {
    let [row] = await this.sql<
      { kid: string; privateKey: Buffer }[]
    >`select kid, private_key from lti_tool_keys order by created_at desc limit 1`;
    if (!row) {
      const { publicKey, privateKey } = await generateKeyPair("RS256", { modulusLength: 2048, extractable: true });
      const kid = `academy-${Date.now().toString(36)}`;
      const pub = { ...(await exportJWK(publicKey)), kid, alg: "RS256", use: "sig" };
      const priv = JSON.stringify({ ...(await exportJWK(privateKey)), kid, alg: "RS256" });
      // Several nodes may race on first use: the first insert wins, everyone reads it back.
      const made = await this.sql`
        insert into lti_tool_keys (kid, private_key, public_jwk)
        select ${kid}, ${this.kms.sealSecret(priv)}, ${this.sql.json(pub)}
        where not exists (select 1 from lti_tool_keys)
      `;
      if (made.count)
        await platformAudit(this.sql, {
          actorId: null,
          action: "platform.lti_tool_key_created",
          target: `lti-key:${kid}`,
          details: { by: "first use" },
        });
      [row] = await this.sql<
        { kid: string; privateKey: Buffer }[]
      >`select kid, private_key from lti_tool_keys order by created_at desc limit 1`;
    }
    const jwk = JSON.parse(this.kms.openSecret(row!.privateKey)) as JWK;
    return { kid: row!.kid, key: await importJWK(jwk, "RS256") };
  }

  /** A new signing key in place of the current one; the old ones stay in the JWKS. Returns both kids. */
  async rotate(): Promise<{ kid: string; previous: string | null }> {
    const [before] = await this.sql<{ kid: string }[]>`select kid from lti_tool_keys order by created_at desc limit 1`;
    const { publicKey, privateKey } = await generateKeyPair("RS256", { modulusLength: 2048, extractable: true });
    const kid = `academy-${Date.now().toString(36)}`;
    const pub = { ...(await exportJWK(publicKey)), kid, alg: "RS256", use: "sig" };
    const priv = JSON.stringify({ ...(await exportJWK(privateKey)), kid, alg: "RS256" });
    await this
      .sql`insert into lti_tool_keys (kid, private_key, public_jwk) values (${kid}, ${this.kms.sealSecret(priv)}, ${this.sql.json(pub)})`;
    this.current = undefined;
    return { kid, previous: before?.kid ?? null };
  }

  async jwks(): Promise<{ keys: JWK[] }> {
    await this.signingKey();
    const rows = await this.sql<{ publicJwk: JWK }[]>`select public_jwk from lti_tool_keys order by created_at desc`;
    return { keys: rows.map((r) => r.publicJwk) };
  }
}

// Where the Content Credentials signing key comes from: a file, or OVHcloud's KMS over TLS 1.3 (ADR 0303, ADR 0610).
import { createHash, createPublicKey, X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { thirdPartyTls } from "@academy/pq-tls";

/**
 * Where the key for Content Credentials is (ADR 0298). The signer knows a key only through this:
 * the certificate chain to put into a signature, and a way to have bytes signed. With `file` the
 * key is a PEM file the signing process reads (development, tests, a small installation). With
 * `transit` it stays in a key management system that speaks the transit API (OpenBao, HashiCorp
 * Vault): the signing process sends a digest and gets a signature back, and never holds the key.
 * With `okms` it stays in OVHcloud's Key Management Service, in software or on its HSM (ADR 0303).
 *
 * Another KMS (PKCS#11, a cloud provider's): write a `KeySource` for it and add it to `keySource`.
 */
export type SigningAlg = "es256" | "es384" | "es512" | "ps256" | "ps384" | "ps512" | "ed25519";

export interface KeyMaterial {
  alg: SigningAlg;
  /** The chain as single PEM certificates, the signing certificate first. */
  certs: Buffer[];
  /** What tells one key and certificate from the next: a signer is kept as long as this stays the same. */
  version: string;
}

export interface KeySource {
  /** For logs and the status pages; never anything secret. */
  readonly name: string;
  /** The key that signs now. Called before every signature: answer from memory, look again at most once a minute. */
  material(): Promise<KeyMaterial>;
  /** The signature over `data` as the algorithm writes it for COSE (ECDSA: r and s, each of the curve's length). */
  sign(material: KeyMaterial, data: Buffer): Promise<Buffer>;
}

export interface TransitSettings {
  /** `http://127.0.0.1:8200`, `https://kms.example`, or `unix:/run/openbao/bao.sock`. */
  addr: string;
  /** Where the transit engine is mounted. */
  mount: string;
  /** The key's name there. */
  key: string;
  /** A file with the token that may sign with that key and read it, and nothing else. Read at every look, so a renewed token is taken up. */
  tokenFile: string;
}

const PEM = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;
export const pemCertificates = (chain: string): Buffer[] =>
  (chain.match(PEM) ?? []).map((pem) => Buffer.from(`${pem}\n`));

/** The curve's algorithm, the hash the KMS is told, and how long r and s are. */
const TRANSIT_TYPES: Record<
  string,
  { alg: SigningAlg; hash: "sha256" | "sha384" | "sha512"; name: string; size: number }
> = {
  "ecdsa-p256": { alg: "es256", hash: "sha256", name: "sha2-256", size: 32 },
  "ecdsa-p384": { alg: "es384", hash: "sha384", name: "sha2-384", size: 48 },
  "ecdsa-p521": { alg: "es512", hash: "sha512", name: "sha2-512", size: 66 },
};

interface TransitKey {
  type?: string;
  exportable?: boolean;
  allow_plaintext_backup?: boolean;
  latest_version?: number;
  keys?: Record<string, { certificate_chain?: string; public_key?: string }>;
}

/**
 * Whether a chain's first certificate is for this key (a PEM public or private key). A chain of another
 * key would sign manifests no verifier accepts: it is refused before it signs anything.
 */
export function leafFitsKey(leaf: Buffer, key: string | Buffer): boolean {
  try {
    return new X509Certificate(leaf).publicKey.equals(createPublicKey(key));
  } catch {
    return false;
  }
}

const LOOK_AGAIN_MS = 60_000;

/**
 * A key in a transit engine. The chain is the one stored with the key (`set-certificate`), so key
 * and certificate can't drift apart. Of the key's versions the newest that has a chain signs: after
 * a rotation the old key goes on signing until the new one's certificate is in (a re-key without a gap).
 * A key that could leave the KMS (exportable, or open to a plaintext backup) is refused.
 */
export class TransitKeySource implements KeySource {
  readonly name: string;
  private kept: { at: number; material: KeyMaterial & { keyVersion: number; type: string } } | null = null;

  constructor(private readonly settings: TransitSettings) {
    this.name = `transit key ${settings.mount}/${settings.key} at ${settings.addr.replace(/\/\/[^/@]*@/, "//")}`;
  }

  async material(): Promise<KeyMaterial> {
    if (this.kept && Date.now() - this.kept.at < LOOK_AGAIN_MS) return this.kept.material;
    const key = await this.call<TransitKey>("GET", `keys/${encodeURIComponent(this.settings.key)}`);
    const type = TRANSIT_TYPES[key.type ?? ""];
    if (!type)
      throw new Error(
        `the key's type ${key.type ?? "?"} isn't one Content Credentials are signed with here (ecdsa-p256, ecdsa-p384, ecdsa-p521)`,
      );
    if (key.exportable || key.allow_plaintext_backup)
      throw new Error("the key can leave the KMS (exportable or open to a plaintext backup): refused");
    const versions = Object.entries(key.keys ?? {})
      .map(([v, k]) => ({
        version: Number(v),
        certs: pemCertificates(k.certificate_chain ?? ""),
        publicKey: k.public_key ?? "",
      }))
      .filter((v) => v.certs.length > 0)
      .sort((a, b) => b.version - a.version);
    const newest = versions[0];
    if (!newest) throw new Error("the key has no certificate chain yet (set-certificate)");
    if (!newest.publicKey)
      throw new Error(`the KMS didn't give the public part of version ${newest.version} of the key`);
    if (!leafFitsKey(newest.certs[0]!, newest.publicKey))
      throw new Error(
        `the first certificate of version ${newest.version}'s chain isn't for this key (the public keys differ)`,
      );
    const fingerprint = createHash("sha256").update(Buffer.concat(newest.certs)).digest("hex").slice(0, 16);
    const material = {
      alg: type.alg,
      certs: newest.certs,
      version: `transit|${this.settings.addr}|${this.settings.mount}|${this.settings.key}|${newest.version}|${fingerprint}`,
      keyVersion: newest.version,
      type: key.type!,
    };
    this.kept = { at: Date.now(), material };
    return material;
  }

  async sign(material: KeyMaterial, data: Buffer): Promise<Buffer> {
    const mine = material as KeyMaterial & { keyVersion?: number; type?: string };
    const type = TRANSIT_TYPES[mine.type ?? ""];
    if (!type || !mine.keyVersion) throw new Error("not a key of this source");
    // The digest goes to the KMS, never the content; "jws" asks for r and s as COSE wants them, not ASN.1.
    const answer = await this.call<{ signature?: string }>("POST", `sign/${encodeURIComponent(this.settings.key)}`, {
      input: createHash(type.hash).update(data).digest("base64"),
      prehashed: true,
      hash_algorithm: type.name,
      marshaling_algorithm: "jws",
      key_version: mine.keyVersion,
    });
    const encoded = /^vault:v\d+:([A-Za-z0-9_-]+)$/.exec(answer.signature ?? "")?.[1];
    const signature = encoded ? Buffer.from(encoded, "base64url") : null;
    if (!signature || signature.length !== type.size * 2)
      throw new Error("the KMS answered without a signature of the expected form");
    return signature;
  }

  private call<T>(method: "GET" | "POST", path: string, body?: object): Promise<T> {
    const { addr, mount, tokenFile } = this.settings;
    const token = readFileSync(tokenFile, "utf8").trim();
    if (!token) throw new Error(`no token in ${tokenFile}`);
    const payload = body ? Buffer.from(JSON.stringify(body)) : null;
    const headers = {
      "x-vault-token": token,
      ...(payload ? { "content-type": "application/json", "content-length": payload.length } : {}),
    };
    const route = `/v1/${mount.replace(/^\/+|\/+$/g, "")}/${path}`;
    const unix = addr.startsWith("unix:") ? addr.slice(5) : null;
    const url = unix ? null : new URL(addr);
    if (url && url.protocol !== "http:" && url.protocol !== "https:")
      throw new Error("the KMS address is http(s) or unix:");
    const send = url?.protocol === "https:" ? httpsRequest : httpRequest;
    const options = unix
      ? { socketPath: unix, path: route, method, headers, timeout: 10_000 }
      : {
          protocol: url!.protocol,
          hostname: url!.hostname,
          port: url!.port,
          path: route,
          method,
          headers,
          timeout: 10_000,
        };
    return new Promise<T>((resolve, reject) => {
      const req = send(options, (res) => {
        const parts: Buffer[] = [];
        res.on("data", (c: Buffer) => parts.push(c));
        res.on("error", reject);
        res.on("end", () => {
          let reply: { data?: T; errors?: unknown[] } = {};
          try {
            reply = JSON.parse(Buffer.concat(parts).toString("utf8") || "{}") as typeof reply;
          } catch {
            // Not JSON: the status says enough.
          }
          if (res.statusCode !== 200 || !reply.data) {
            // The KMS's own words, cut short; a token never appears in them.
            const why = Array.isArray(reply.errors) ? reply.errors.map(String).join("; ").slice(0, 200) : "";
            return reject(new Error(`the KMS answered ${res.statusCode}${why ? `: ${why}` : ""}`));
          }
          resolve(reply.data);
        });
      });
      req.on("timeout", () => req.destroy(new Error("the KMS didn't answer in time")));
      req.on("error", reject);
      req.end(payload ?? undefined);
    });
  }
}

export interface OkmsSettings {
  /** The KMS's regional address, e.g. `https://eu-west-rbx.okms.ovh.net`. */
  endpoint: string;
  /** The KMS's id (a UUID, shown on its dashboard). */
  okmsId: string;
  /** The service key's id (a UUID). */
  keyId: string;
  /** The certificate chain for the key, as a PEM file, the signing certificate first: this KMS keeps none. Not read for a certificate request. */
  chainFile?: string;
  /** … or the chain itself as PEM, where the settings come from the database (ADR 0364). */
  chainPem?: string;
  /** An access certificate and its key (PEM files), for mutual TLS; */
  clientCert?: string | null;
  clientKey?: string | null;
  /** … or the two themselves as PEM, where the settings come from the database. */
  clientCertPem?: string | null;
  clientKeyPem?: string | null;
  /** or a file with a token (a personal access token or a service account's). */
  tokenFile?: string | null;
}

/** The curve's algorithm, the hash, and how long r and s are. */
const OKMS_CURVES: Record<
  string,
  { alg: SigningAlg; name: "ES256" | "ES384" | "ES512"; hash: "sha256" | "sha384" | "sha512"; size: number }
> = {
  "P-256": { alg: "es256", name: "ES256", hash: "sha256", size: 32 },
  "P-384": { alg: "es384", name: "ES384", hash: "sha384", size: 48 },
  "P-521": { alg: "es512", name: "ES512", hash: "sha512", size: 66 },
};

/** A key in the KMS, as far as a signer and a certificate request need it. */
export interface OkmsKeyFacts {
  curve: string;
  /** The public point, base64url, as in a JWK. */
  x: string;
  y: string;
  protection: "HSM" | "SOFTWARE" | null;
}

interface OkmsKey {
  type?: string;
  curve?: string;
  operations?: string[];
  protectionLevel?: string;
  attributes?: { state?: string; extractable?: boolean } | null;
  keys?: { kty?: string; crv?: string; x?: string; y?: string; d?: string }[] | null;
}

/** r and s from an ASN.1 ECDSA signature, each left-padded to the curve's length; null when it isn't one. */
function derToRaw(der: Buffer, size: number): Buffer | null {
  try {
    let at = 0;
    const length = () => {
      let n = der[at++]!;
      if (n & 0x80) {
        let bytes = n & 0x7f;
        n = 0;
        while (bytes--) n = (n << 8) | der[at++]!;
      }
      return n;
    };
    if (der[at++] !== 0x30) return null;
    if (length() !== der.length - at) return null;
    const out = Buffer.alloc(size * 2);
    for (const offset of [0, size]) {
      if (der[at++] !== 0x02) return null;
      const n = length();
      let part = der.subarray(at, at + n);
      at += n;
      while (part.length > size && part[0] === 0) part = part.subarray(1);
      if (part.length > size) return null;
      part.copy(out, offset + size - part.length);
    }
    return at === der.length ? out : null;
  } catch {
    return null;
  }
}

/**
 * A key in OVHcloud's Key Management Service (OKMS), in software or on its HSM. The signer sends the
 * digest (`isdigest`) and gets the signature back; the key never leaves the KMS. The KMS keeps no
 * certificates, so the chain is a file here; it is taken only if its signing certificate is this
 * key's (the public keys are compared), so a wrong file can't produce signatures nobody can check.
 * Refused: a key that isn't active, that may not sign, or whose private part can leave the KMS.
 */
export class OkmsKeySource implements KeySource {
  readonly name: string;
  private kept: { at: number; material: KeyMaterial & { curve: string } } | null = null;
  private protection: "HSM" | "SOFTWARE" | null = null;

  constructor(private readonly settings: OkmsSettings) {
    this.name = `OVHcloud KMS key ${settings.keyId} at ${new URL(settings.endpoint).host}`;
  }

  /**
   * The key as the KMS describes it, checked: its curve, its public part, and how it is protected
   * (`HSM` or `SOFTWARE`). Needs no certificate, so a certificate request can be written before
   * there is one.
   */
  async key(): Promise<OkmsKeyFacts> {
    const key = await this.call<OkmsKey>("GET", "?format=jwk");
    const curve = OKMS_CURVES[key.curve ?? ""];
    if (key.type !== "EC" || !curve)
      throw new Error(
        `the key is ${key.type ?? "?"} ${key.curve ?? ""}: Content Credentials are signed here with an EC key on P-256, P-384 or P-521`,
      );
    if (!(key.operations ?? []).includes("sign")) throw new Error('the key may not sign (its operations lack "sign")');
    const state = key.attributes?.state;
    if (state && state !== "active") throw new Error(`the key is ${state}, not active`);
    const jwk = (key.keys ?? [])[0];
    if (!jwk?.x || !jwk.y) throw new Error("the KMS didn't give the key's public part");
    if (jwk.d || key.attributes?.extractable === true)
      throw new Error("the key's private part can leave the KMS (the key is extractable): refused");
    return {
      curve: key.curve!,
      x: jwk.x,
      y: jwk.y,
      protection: key.protectionLevel === "HSM" ? "HSM" : key.protectionLevel === "SOFTWARE" ? "SOFTWARE" : null,
    };
  }

  async material(): Promise<KeyMaterial> {
    if (this.kept && Date.now() - this.kept.at < LOOK_AGAIN_MS) return this.kept.material;
    const key = await this.key();
    const curve = OKMS_CURVES[key.curve]!;
    const where =
      this.settings.chainPem !== undefined
        ? "the certificate chain in the settings"
        : (this.settings.chainFile ?? "the chain");
    const certs = pemCertificates(this.settings.chainPem ?? readFileSync(this.settings.chainFile ?? "", "utf8"));
    if (!certs.length)
      throw new Error(
        this.settings.chainPem !== undefined
          ? "no certificate chain is set for the key yet"
          : `no certificate in ${where}`,
      );
    const leaf = new X509Certificate(certs[0]!).publicKey.export({ format: "jwk" });
    if (leaf.kty !== "EC" || leaf.crv !== key.curve || leaf.x !== key.x || leaf.y !== key.y)
      throw new Error(`the first certificate in ${where} isn't for this key (the public keys differ)`);
    const fingerprint = createHash("sha256").update(Buffer.concat(certs)).digest("hex").slice(0, 16);
    const material = {
      alg: curve.alg,
      certs,
      version: `okms|${this.settings.endpoint}|${this.settings.okmsId}|${this.settings.keyId}|${fingerprint}`,
      curve: key.curve,
    };
    this.kept = { at: Date.now(), material };
    this.protection = key.protection;
    return material;
  }

  /** How the KMS protects the key, once it has been asked: `HSM`, `SOFTWARE`, or null where it doesn't say. */
  protectionLevel(): "HSM" | "SOFTWARE" | null {
    return this.protection;
  }

  async sign(material: KeyMaterial, data: Buffer): Promise<Buffer> {
    return this.signWith((material as KeyMaterial & { curve?: string }).curve ?? "", data);
  }

  /** r and s over `data`, with the key on `curve` (what `key()` said). */
  async signWith(curveName: string, data: Buffer): Promise<Buffer> {
    const curve = OKMS_CURVES[curveName];
    if (!curve) throw new Error("not a key of this source");
    // The digest goes to the KMS, never the content; "raw" asks for r and s as COSE wants them.
    const answer = await this.call<{ signature?: string }>("POST", "/sign?format=raw", {
      message: createHash(curve.hash).update(data).digest("base64"),
      alg: curve.name,
      isdigest: true,
    });
    const text = answer.signature ?? "";
    const bytes = /^[A-Za-z0-9_-]+$/.test(text) ? Buffer.from(text, "base64url") : Buffer.from(text, "base64");
    // r and s side by side is what was asked for; an ASN.1 signature is taken apart rather than refused.
    const signature = bytes.length === curve.size * 2 ? bytes : derToRaw(bytes, curve.size);
    if (!signature) throw new Error("the KMS answered without a signature of the expected form");
    return signature;
  }

  private call<T>(method: "GET" | "POST", path: string, body?: object): Promise<T> {
    const { endpoint, okmsId, keyId, tokenFile } = this.settings;
    const fromSettings = !!(this.settings.clientCertPem && this.settings.clientKeyPem);
    const clientCert = fromSettings ? this.settings.clientCertPem! : this.settings.clientCert;
    const clientKey = fromSettings ? this.settings.clientKeyPem! : this.settings.clientKey;
    const url = new URL(endpoint);
    if (url.protocol !== "https:" && !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
      throw new Error("the KMS address is https");
    const token = tokenFile ? readFileSync(tokenFile, "utf8").trim() : null;
    if (!token && !(clientCert && clientKey))
      throw new Error("no way to sign in to the KMS: an access certificate with its key, or a token file");
    const payload = body ? Buffer.from(JSON.stringify(body)) : null;
    const headers = {
      accept: "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(payload ? { "content-type": "application/json", "content-length": payload.length } : {}),
    };
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const options = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port,
      method,
      headers,
      timeout: 10_000,
      path: `/api/${encodeURIComponent(okmsId)}/v1/servicekey/${encodeURIComponent(keyId)}${path}`,
      ...(clientCert && clientKey
        ? fromSettings
          ? { cert: clientCert, key: clientKey }
          : { cert: readFileSync(clientCert), key: readFileSync(clientKey) }
        : {}),
      // The conformance programme asks for TLS 1.3 between the generator's parts; OVHcloud's KMS speaks it.
      // The post-quantum hybrid first, a fallback logged (ADR 0610).
      ...thirdPartyTls(),
    };
    return new Promise<T>((resolve, reject) => {
      const req = send(options, (res) => {
        const parts: Buffer[] = [];
        res.on("data", (c: Buffer) => parts.push(c));
        res.on("error", reject);
        res.on("end", () => {
          let reply: unknown = null;
          try {
            reply = JSON.parse(Buffer.concat(parts).toString("utf8") || "null");
          } catch {
            // Not JSON: the status says enough.
          }
          if (res.statusCode !== 200 || !reply) {
            // The KMS's own words, cut short; a token never appears in them.
            const errors = (reply as { errors?: unknown } | null)?.errors;
            const why = Array.isArray(errors) ? errors.map(String).join("; ").slice(0, 200) : "";
            return reject(new Error(`the KMS answered ${res.statusCode}${why ? `: ${why}` : ""}`));
          }
          resolve(reply as T);
        });
      });
      req.on("timeout", () => req.destroy(new Error("the KMS didn't answer in time")));
      req.on("error", (err) => reject(new Error(`the KMS can't be reached: ${err.message}`)));
      req.end(payload ?? undefined);
    });
  }
}

// OVHcloud's KMS: wraps and unwraps file keys with a service key, over TLS 1.3 with the hybrid key exchange first.
import { readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { thirdPartyTls } from "@academy/pq-tls";

/**
 * A symmetric service key in OVHcloud's Key Management Service (OKMS), for keys that wrap other keys
 * (the file key, ADR 0448). The key never leaves the KMS: it encrypts and decrypts what it is sent,
 * bound to a context. Signing in as for Content Credentials (media/key-source.ts, ADR 0303): an access
 * certificate with its key (mutual TLS), or a token file.
 */
export interface OkmsConnection {
  /** The KMS's regional address, e.g. `https://eu-west-rbx.okms.ovh.net`. */
  endpoint: string;
  okmsId: string;
  /** The service key's id. */
  keyId: string;
  clientCert?: string | null;
  clientKey?: string | null;
  tokenFile?: string | null;
}

/** Why a call failed: `refused` when the KMS answered (access taken away, key disabled), `unreachable` otherwise. */
export class OkmsError extends Error {
  constructor(
    message: string,
    readonly kind: "refused" | "unreachable",
  ) {
    super(message);
  }
}

/** Seals and opens small secrets (file keys) with a service key in OVHcloud's KMS, over its REST API. */
export class OkmsCipher {
  constructor(private readonly settings: OkmsConnection) {}

  /** `plaintext` sealed by the service key, bound to `context`: the KMS's ciphertext (a JWE). */
  async encrypt(plaintext: Buffer, context: string): Promise<string> {
    const answer = await this.call<{ ciphertext?: string }>("/encrypt", {
      plaintext: plaintext.toString("base64"),
      context,
    });
    if (typeof answer.ciphertext !== "string" || !answer.ciphertext)
      throw new OkmsError("the KMS answered without a ciphertext", "refused");
    return answer.ciphertext;
  }

  async decrypt(ciphertext: string, context: string): Promise<Buffer> {
    const answer = await this.call<{ plaintext?: string }>("/decrypt", { ciphertext, context });
    if (typeof answer.plaintext !== "string") throw new OkmsError("the KMS answered without a plaintext", "refused");
    return Buffer.from(answer.plaintext, "base64");
  }

  private call<T>(path: string, body: object, method: "POST" = "POST"): Promise<T> {
    const { endpoint, okmsId, keyId, tokenFile } = this.settings;
    const { clientCert, clientKey } = this.settings;
    const url = new URL(endpoint);
    if (url.protocol !== "https:" && !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
      throw new Error("the KMS address is https");
    const token = tokenFile ? readFileSync(tokenFile, "utf8").trim() : null;
    if (!token && !(clientCert && clientKey))
      throw new Error("no way to sign in to the KMS: an access certificate with its key, or a token file");
    const payload = Buffer.from(JSON.stringify(body));
    const headers = {
      accept: "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      "content-type": "application/json",
      "content-length": payload.length,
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
      ...(clientCert && clientKey ? { cert: readFileSync(clientCert), key: readFileSync(clientKey) } : {}),
      // OVHcloud's KMS speaks TLS 1.3 (ADR 0303); the post-quantum hybrid first, a fallback logged (ADR 0610).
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
            // A 4xx says no (access taken away, the key disabled); a 5xx is a passing trouble.
            const kind = (res.statusCode ?? 500) >= 400 && (res.statusCode ?? 500) < 500 ? "refused" : "unreachable";
            return reject(new OkmsError(`the KMS answered ${res.statusCode}${why ? `: ${why}` : ""}`, kind));
          }
          resolve(reply as T);
        });
      });
      req.on("timeout", () => req.destroy(new Error("the KMS didn't answer in time")));
      req.on("error", (err) =>
        reject(
          err instanceof OkmsError ? err : new OkmsError(`the KMS can't be reached: ${err.message}`, "unreachable"),
        ),
      );
      req.end(payload);
    });
  }
}

/**
 * The signer in its own container (c2pa-signer.ts), asked over its socket: the file goes there and comes back
 * marked, with what it carries.
 */
import { contentCredentialsProduct } from "./names.js";
import {
  CREDENTIALS,
  type AiMediaInfo,
  type Credentials,
  type CredentialsSeen,
  type Marked,
} from "./provenance-types.js";

/** The largest file sent to the signer in its container; larger ones keep the XMP label only. */
export const SIGNER_MAX_BYTES = 100 * 1024 * 1024;

/** The marks from the signer in its container (c2pa-signer.ts), over its socket; null when it can't be asked. */
export async function markRemote(socket: string, data: Buffer, info: AiMediaInfo): Promise<Marked | null> {
  if (data.length > SIGNER_MAX_BYTES) return null;
  const { request } = await import("node:http");
  return new Promise((resolve) => {
    const req = request(
      {
        socketPath: socket,
        method: "POST",
        path: "/mark",
        timeout: 60_000,
        headers: {
          "content-type": "application/octet-stream",
          "content-length": data.length,
          "x-ai-media": Buffer.from(
            JSON.stringify({ generator: info.generator, kind: info.kind, product: contentCredentialsProduct() }),
          ).toString("base64url"),
        },
      },
      (res) => {
        const parts: Buffer[] = [];
        res.on("data", (c: Buffer) => parts.push(c));
        res.on("end", () => {
          const marks = String(res.headers["x-marks"] ?? "");
          const credentials = String(res.headers["x-credentials"] ?? "") as Credentials;
          if (res.statusCode !== 200 || !CREDENTIALS.includes(credentials)) return resolve(null);
          let came: CredentialsSeen | null = null;
          try {
            came = JSON.parse(
              Buffer.from(String(res.headers["x-came"] ?? ""), "base64url").toString("utf8") || "null",
            ) as CredentialsSeen | null;
          } catch {
            // An older signer says nothing of it.
          }
          resolve({
            data: Buffer.concat(parts),
            marks: { xmp: marks.includes("xmp"), c2pa: marks.includes("c2pa") },
            credentials,
            came,
          });
        });
        res.on("error", () => resolve(null));
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (err) => {
      console.warn(`Content Credentials signer not reached: ${err.message}`);
      resolve(null);
    });
    req.end(data);
  });
}

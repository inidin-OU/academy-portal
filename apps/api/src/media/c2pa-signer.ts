import { chmodSync, existsSync, unlinkSync } from "node:fs";
import { createServer, type Server } from "node:http";
import {
  AI_MEDIA_KINDS,
  contentCredentialsOn,
  contentCredentialsProduct,
  generatorName,
  markHere,
  SIGNER_MAX_BYTES,
  type AiMediaInfo,
  type AiMediaKind,
  type ContentCredentialsConfig,
} from "./provenance.js";

/**
 * The Content Credentials signer in its container (ADR 0290), where the C2PA library's native part
 * doesn't run on the host: it listens on a Unix socket only (the container has no network), takes a
 * file the AI made with what made it, and answers the file with the IPTC label and signed Content
 * Credentials, or unchanged where it came with a provider's own. It holds the signing key; the API
 * holds none. It writes the manifest itself: a caller names only the generator and the product
 * (letters, digits and a few signs; ADR 0500) and one of the fixed kinds, never free text (ADR 0295).
 * POST /mark (body: the file, header x-ai-media: base64url JSON {generator, kind, product?}; the
 * answer's x-marks and x-credentials say what the file carries); GET /status: {"c2pa": true|false}.
 */
export function startSigner(opts: {
  socket: string;
  config: ContentCredentialsConfig;
  log?: Pick<Console, "log" | "warn">;
}): Promise<Server> {
  const log = opts.log ?? console;
  const server = createServer((req, res) => {
    const done = (status: number, body: Buffer | string, headers: Record<string, string> = {}) => {
      res.writeHead(status, {
        "content-type": typeof body === "string" ? "application/json" : "application/octet-stream",
        ...headers,
      });
      res.end(body);
    };
    if (req.method === "GET" && req.url === "/status") {
      void contentCredentialsOn(opts.config).then(
        (on) => done(200, JSON.stringify({ c2pa: on })),
        () => done(500, '{"error":"status_failed"}'),
      );
      return;
    }
    if (req.method !== "POST" || req.url !== "/mark") return done(404, '{"error":"not_found"}');
    let info: AiMediaInfo;
    try {
      const raw = JSON.parse(
        Buffer.from(String(req.headers["x-ai-media"] ?? ""), "base64url").toString("utf8"),
      ) as Partial<AiMediaInfo> & { product?: unknown };
      const generator = typeof raw.generator === "string" ? generatorName(raw.generator) : "";
      if (!generator) throw new Error("generator");
      if (typeof raw.kind !== "string" || !Object.hasOwn(AI_MEDIA_KINDS, raw.kind)) throw new Error("kind");
      info = { generator, kind: raw.kind as AiMediaKind };
      // The one API this signer serves names its operator's product; an older API names none.
      if (typeof raw.product === "string") contentCredentialsProduct(raw.product);
    } catch {
      return done(400, '{"error":"x-ai-media"}');
    }
    const parts: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > SIGNER_MAX_BYTES) {
        done(413, '{"error":"too_large"}');
        req.destroy();
        return;
      }
      parts.push(c);
    });
    req.on("end", () => {
      if (size > SIGNER_MAX_BYTES) return;
      void markHere(opts.config, Buffer.concat(parts), info)
        .then((m) =>
          done(200, m.data, {
            "x-marks": [m.marks.xmp && "xmp", m.marks.c2pa && "c2pa"].filter(Boolean).join(","),
            "x-credentials": m.credentials,
            "x-came": Buffer.from(JSON.stringify(m.came ?? null)).toString("base64url"),
          }),
        )
        .catch((err: Error) => {
          log.warn(`marking failed: ${err.message}`);
          done(500, '{"error":"failed"}');
        });
    });
  });
  server.requestTimeout = 120_000;
  return new Promise((resolve, reject) => {
    const unix = process.platform !== "win32";
    if (unix && existsSync(opts.socket)) unlinkSync(opts.socket);
    server.once("error", reject);
    server.listen(opts.socket, () => {
      // The API's group connects (the socket's folder is that group's alone).
      if (unix) chmodSync(opts.socket, 0o660);
      resolve(server);
    });
  });
}

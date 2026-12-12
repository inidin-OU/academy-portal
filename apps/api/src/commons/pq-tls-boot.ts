// Sets post-quantum TLS as the process's default before anything connects; imported first by every entry point.
import { applyPqTlsDefaults } from "@academy/pq-tls";

/**
 * Imported first by every entry point of the API (the server and its command-line tools): TLS 1.3
 * and the post-quantum hybrid become the process's defaults, and a handshake that fell back to a
 * classic curve is logged with its host (ADR 0610). The logger comes later; until then the console.
 */
applyPqTlsDefaults((host, group) =>
  console.warn(JSON.stringify({ level: "warn", host, group, msg: "TLS without the post-quantum hybrid" })),
);

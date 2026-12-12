// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "../commons/pq-tls-boot.js";
import { startSigner } from "./c2pa-signer.js";
import { contentCredentialsError, contentCredentialsKeySource, contentCredentialsOn } from "./provenance.js";

/**
 * The Content Credentials signer's service (ADR 0290), run in the container academy-c2pa by
 * academy-c2pa.service: no network, read-only, no capabilities. It reads only its own environment:
 * C2PA_SOCKET, C2PA_LIBRARY_PATH (read by the library), C2PA_SIGNING_CERT, C2PA_SIGNING_KEY,
 * C2PA_SIGNING_ALG, C2PA_TSA_URL (which needs network, so normally unset here), C2PA_TRUST_ANCHORS,
 * and for a key in a KMS (ADR 0298) C2PA_KEY_SOURCE=transit with C2PA_TRANSIT_ADDR,
 * C2PA_TRANSIT_TOKEN_FILE, C2PA_TRANSIT_KEY and C2PA_TRANSIT_MOUNT; C2PA_MODE=production has the
 * signer prove itself against the trust list before it starts (ADR 0299).
 */
const socket = process.env.C2PA_SOCKET || "/run/c2pa/sign.sock";
const alg = (process.env.C2PA_SIGNING_ALG || "es256") as "es256";
const mode = process.env.C2PA_MODE === "production" ? ("production" as const) : ("test" as const);
const transit =
  process.env.C2PA_KEY_SOURCE === "transit"
    ? {
        addr: process.env.C2PA_TRANSIT_ADDR ?? "",
        tokenFile: process.env.C2PA_TRANSIT_TOKEN_FILE ?? "",
        key: process.env.C2PA_TRANSIT_KEY || "c2pa-claim-signing",
        mount: process.env.C2PA_TRANSIT_MOUNT || "transit",
      }
    : null;
if (transit && !(transit.addr && transit.tokenFile)) {
  console.error("academy-c2pa: C2PA_KEY_SOURCE=transit needs C2PA_TRANSIT_ADDR and C2PA_TRANSIT_TOKEN_FILE");
  process.exit(1);
}
const config = {
  contentCredentials: {
    cert: process.env.C2PA_SIGNING_CERT || null,
    key: process.env.C2PA_SIGNING_KEY || null,
    alg,
    tsaUrl: process.env.C2PA_TSA_URL || null,
    socket: null,
    stored: null,
    trustAnchors: process.env.C2PA_TRUST_ANCHORS || null,
    transit,
    mode,
  },
};

const on = await contentCredentialsOn(config);
if (!on) {
  console.error(
    `academy-c2pa: no signer: ${contentCredentialsError() ?? "the C2PA library or the certificate could not be loaded"}`,
  );
  // In production a signer that can't prove itself stays up and labels the files (they get no
  // signature, and the reason is in the log): starting over every few seconds would help nobody.
  if (mode !== "production") process.exit(1);
}
const server = await startSigner({ socket, config });
// As the container's first process, node gets no default handlers: stop cleanly on docker stop.
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => server.close(() => process.exit(0)));
console.log(
  on
    ? `academy-c2pa: signing at ${socket} with ${contentCredentialsKeySource(config)}, ${mode} mode`
    : `academy-c2pa: at ${socket}, labelling only (${mode} mode, no signer)`,
);

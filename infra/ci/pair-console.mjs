/**
 * The console's half of a lab node's pairing for the installer's end-to-end tests (infra/ci/e2e-lib.sh, lab_pair):
 * with the portal machine's own Node, as the console does it. The openssl and curl of Debian 12 and Ubuntu 24.04
 * (OpenSSL 3.0), and those of EL 9 by its crypto policy, can neither read the node's ML-DSA-65 certificate nor
 * speak the hybrid key exchange the pairing asks for.
 *
 *   node pair-console.mjs <address> <port> fingerprint      the certificate's SHA-256
 *   node pair-console.mjs <address> <port> pair < body      the answer's status
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { request } from "node:https";

const [host, port, what] = process.argv.slice(2);
const pair = what === "pair";
// The certificate is the node's own: the caller compares its SHA-256 with the one in the pairing code.
const req = request(
  {
    host,
    port,
    path: "/v1/pair",
    method: pair ? "POST" : "GET",
    headers: pair ? { "content-type": "application/json" } : {},
    rejectUnauthorized: false,
    minVersion: "TLSv1.3",
    ecdhCurve: "X25519MLKEM768",
    agent: false,
    timeout: 15_000,
  },
  (res) => {
    const cert = res.socket.getPeerCertificate().raw;
    process.stdout.write(pair ? String(res.statusCode) : createHash("sha256").update(cert).digest("hex"));
    res.resume();
  },
);
req.on("timeout", () => req.destroy(new Error("no answer within 15 s")));
req.on("error", (err) => {
  process.stderr.write(`${err.message}\n`);
  process.exitCode = 1;
});
req.end(pair ? readFileSync(0) : undefined);

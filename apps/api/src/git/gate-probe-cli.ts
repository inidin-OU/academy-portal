// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "../commons/pq-tls-boot.js";
import { probeGate } from "./gate.js";

/**
 * The split check's real call through the Git gate (ADR 0265), run by deploy/update.sh as the
 * API's user: one allowed call (a throwaway repository, its HEAD read back) and one refused
 * (`git config`). Prints both lines and the throwaway repository's path inside the container,
 * which the deploy removes; exits 1 when either isn't as it should be.
 */
const r = await probeGate(process.argv[2] || "/run/academy-git/gate.sock");
console.log(`allowed: ${r.allowed}`);
console.log(`refused: ${r.refused}`);
console.log(`repository: ${r.repository}`);
process.exit(r.ok ? 0 : 1);

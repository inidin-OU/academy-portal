// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "../commons/pq-tls-boot.js";
import { readFile } from "node:fs/promises";
import { complianceStatus } from "./compliance-status.js";

// Called only by the restricted, read-only deploy verification command, as root for /proc access.
// No database, application mutation, customer data, environment dump or raw error output.
const pid = process.argv[2];
if (!pid || !/^[1-9][0-9]*$/.test(pid)) {
  process.stderr.write("compliance verification: an active API process is required\n");
  process.exit(2);
}
try {
  const environment = await readFile(`/proc/${pid}/environ`, "utf8");
  process.stdout.write(`compliance verification: ${JSON.stringify(complianceStatus(environment))}\n`);
} catch {
  process.stderr.write("compliance verification: unable to verify the active API setting\n");
  process.exitCode = 1;
}

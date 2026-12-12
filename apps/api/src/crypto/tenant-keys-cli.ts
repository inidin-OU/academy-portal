// The command that wraps the organisations' data keys anew by the key service of the settings, or back to the master key.
import "../commons/pq-tls-boot.js";
import { loadConfig } from "../config.js";
import { createSql } from "../db/client.js";
import { LocalKms } from "./kms.js";
import { describeRewrap, rewrapTenantKeys } from "./tenant-rewrap.js";
import { tenantWrapping, tenantWrappingBack } from "./tenant-wrap.js";

/*
 * node dist/crypto/tenant-keys-cli.js rewrap|back (ADR 0618). The pq-tls boot import comes first: TLS 1.3 and the
 * post-quantum hybrid for the KMS connection (ADR 0610).
 * - rewrap: the organisations' platform-managed data keys go to the service TENANT_KEY_SOURCE names (okms:
 *   OVHcloud's KMS; platform: the master key). It also runs after every migration (db/migrate-cli.ts).
 * - back: all of them to the master key, whatever the settings say, before a rollback to a release older than
 *   ADR 0618 (deploy/app-update.sh does it by itself); it needs the KMS connection to open them.
 * Exit 1 when a key could not be opened (it is left as it is; run it again).
 */
const command = process.argv[2];
if (command !== "rewrap" && command !== "back") {
  console.error("usage: tenant-keys-cli.js rewrap|back");
  process.exit(2);
}
const config = loadConfig();
const sql = createSql(config.databaseUrl, { max: 1 });
try {
  const kms = new LocalKms(config.kmsMasterKey, config.consoleKmsKey);
  const okms = config.tenantKeys.okms;
  const wrapping = command === "back" ? tenantWrappingBack(kms, okms) : tenantWrapping(kms, okms);
  const result = await rewrapTenantKeys(sql, wrapping);
  console.log(describeRewrap(result));
  if (result.unreadable) process.exitCode = 1;
} finally {
  await sql.end();
}

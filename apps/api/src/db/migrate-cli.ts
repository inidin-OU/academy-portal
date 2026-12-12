// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "../commons/pq-tls-boot.js";
import { loadConfig } from "../config.js";
import { describeRekey, rekeyConsoleSecrets } from "../crypto/console-keys.js";
import { LocalKms } from "../crypto/kms.js";
import { describeRewrap, rewrapTenantKeys } from "../crypto/tenant-rewrap.js";
import { tenantWrapping } from "../crypto/tenant-wrap.js";
import { createSql } from "./client.js";
import { migrate } from "./migrate.js";

const config = loadConfig();
const sql = createSql(config.databaseUrl, { max: 1 });
try {
  const applied = await migrate(sql, undefined, (m) => console.log(m));
  console.log(applied.length ? `applied ${applied.length} migration(s)` : "database is up to date");
  // What the admin console manages, moved to its own key (ADR 0442): on every run, so an older
  // server's or an imported database's values are moved before the console starts. The migrations
  // are in by now: a failure here is reported, not a failed migration.
  try {
    console.log(
      describeRekey(
        "rekey",
        await rekeyConsoleSecrets(
          sql,
          { masterKey: config.kmsMasterKey, consoleKey: config.consoleKmsKey, tenantOkms: config.tenantKeys.okms },
          "rekey",
        ),
      ),
    );
  } catch (err) {
    console.error(
      `!! console keys: not moved (${err instanceof Error ? err.message : String(err)}); run dist/crypto/console-keys-cli.js rekey`,
    );
  }
  // The organisations' data keys, wrapped anew by the service TENANT_KEY_SOURCE names (ADR 0618): resumable, so a
  // stop or a refusal of the KMS is reported and the next run goes on. Nothing to do while all are where they belong.
  try {
    const kms = new LocalKms(config.kmsMasterKey, config.consoleKmsKey);
    console.log(describeRewrap(await rewrapTenantKeys(sql, tenantWrapping(kms, config.tenantKeys.okms))));
  } catch (err) {
    console.error(
      `!! tenant keys: not wrapped anew (${err instanceof Error ? err.message : String(err)}); run dist/crypto/tenant-keys-cli.js rewrap`,
    );
  }
} finally {
  await sql.end();
}

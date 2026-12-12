// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "../commons/pq-tls-boot.js";
import { loadConfig } from "../config.js";
import { createSql } from "../db/client.js";
import { describeRekey, rekeyConsoleSecrets } from "./console-keys.js";

/*
 * node dist/crypto/console-keys-cli.js rekey|back (ADR 0442). `rekey` also runs after every migration
 * (db/migrate-cli.ts); `back` before a rollback to a release without the console's key
 * (migrate-cli does it by itself after the migrations).
 */
const direction = process.argv[2];
if (direction !== "rekey" && direction !== "back") {
  console.error("usage: console-keys-cli.js rekey|back");
  process.exit(2);
}
const config = loadConfig();
const sql = createSql(config.databaseUrl, { max: 1 });
try {
  console.log(
    describeRekey(
      direction,
      await rekeyConsoleSecrets(
        sql,
        { masterKey: config.kmsMasterKey, consoleKey: config.consoleKmsKey, tenantOkms: config.tenantKeys.okms },
        direction,
      ),
    ),
  );
} finally {
  await sql.end();
}

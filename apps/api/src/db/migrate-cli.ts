import { loadConfig } from "../config.js";
import { describeRekey, rekeyConsoleSecrets } from "../crypto/console-keys.js";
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
        await rekeyConsoleSecrets(sql, { masterKey: config.kmsMasterKey, consoleKey: config.consoleKmsKey }, "rekey"),
      ),
    );
  } catch (err) {
    console.error(
      `!! console keys: not moved (${err instanceof Error ? err.message : String(err)}); run dist/crypto/console-keys-cli.js rekey`,
    );
  }
} finally {
  await sql.end();
}

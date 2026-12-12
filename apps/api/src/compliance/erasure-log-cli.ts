// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "../commons/pq-tls-boot.js";
import { loadConfig } from "../config.js";
import { createSql } from "../db/client.js";
import { missingErasures, saveErasureLog } from "./erasure-log.js";

/**
 * The erasure log by hand (ADR 0316), for a restore:
 *   save     before restoring: the database's log into the file (what it has and the file had)
 *   replay   after restoring: runs the erasures the file knows and the database doesn't (the API does
 *            this itself when its background work starts; this is for doing it at once)
 *   status   how many entries the file has and how many of them the database misses
 * `--file <path>` reads another copy, e.g. one kept off the server; the default is ERASURE_LOG_FILE.
 *
 *   node --env-file=/etc/Academy-api.env apps/api/dist/compliance/erasure-log-cli.js replay
 */
const [command, ...rest] = process.argv.slice(2);
const at = rest.indexOf("--file");
const config = loadConfig();
const file = at >= 0 && rest[at + 1] ? rest[at + 1]! : config.erasureLogFile;

if (command === "save" || command === "status") {
  const sql = createSql(config.databaseUrl, { max: 1 });
  try {
    if (command === "save") {
      const entries = await saveErasureLog(sql, file);
      console.log(`erasure log: ${entries.length} entries in ${file}`);
    } else {
      const missing = await missingErasures(sql, file);
      console.log(`erasure log ${file}: ${missing.length} erasure(s) the database doesn't have`);
    }
  } finally {
    await sql.end();
  }
} else if (command === "replay") {
  const { createServices } = await import("../services.js");
  const { alertFailedReplays, replayErasures } = await import("./erase.js");
  const services = createServices(config);
  const log = {
    error: (obj: unknown, msg?: string) => console.error(msg ?? "", obj),
    warn: (obj: unknown, msg?: string) => console.warn(msg ?? "", obj),
  };
  try {
    const { replayed, failed, queued } = await replayErasures({ ...services, config, erasureLogFile: file, log });
    await alertFailedReplays({ sql: services.sql, mailer: services.mailer, config, log }, failed, queued);
    console.log(
      `erasures run again: ${replayed}, failed: ${failed.length}, handed to the platform job: ${queued.length}`,
    );
    if (failed.length) process.exitCode = 1;
  } finally {
    await services.close();
  }
} else {
  console.error("usage: erasure-log-cli.js save|replay|status [--file <path>]");
  process.exitCode = 2;
}

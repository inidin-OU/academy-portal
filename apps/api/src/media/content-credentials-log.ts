import type { Sql } from "../db/client.js";
import { recordContentCredentials, type ContentCredentialsLine } from "./provenance.js";

/**
 * Keeps a line for every file the AI made as it went through the marking (ADR 0310), in
 * `content_credentials_log`: what it came with and what the portal did. The admin console reads
 * the lines; nothing in them names a person, an organisation or a file. Writing a line never
 * holds up or fails the file it is about. Lines older than 90 days go, looked at once an hour.
 */
const KEEP_DAYS = 90;
const PRUNE_EVERY_MS = 60 * 60 * 1000;

export function keepContentCredentialsLog(sql: Sql): void {
  let pruned = 0;
  recordContentCredentials((line: ContentCredentialsLine) => {
    void (async () => {
      try {
        await sql`
          insert into content_credentials_log (kind, generator, media_type, bytes, came_state, came_signer, came_ai, outcome, reason, mode, key_source)
          values (${line.kind}, ${line.generator}, ${line.mediaType}, ${line.bytes}, ${line.came?.state ?? null}, ${line.came?.signer?.slice(0, 200) ?? null}, ${line.came?.ai ?? null},
                  ${line.outcome}, ${line.reason?.slice(0, 500) ?? null}, ${line.mode}, ${line.keySource})`;
        if (Date.now() - pruned > PRUNE_EVERY_MS) {
          pruned = Date.now();
          await sql`delete from content_credentials_log where at < now() - make_interval(days => ${KEEP_DAYS})`;
        }
      } catch (err) {
        console.warn(`Content Credentials: a line could not be kept: ${(err as Error).message}`);
      }
    })();
  });
}

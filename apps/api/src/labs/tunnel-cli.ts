import { loadConfig } from "../config.js";
import { createSql } from "../db/client.js";
import { peersConfig, tunnelPeers } from "./joins.js";

// The hub's peers (ADR 0213), for the main server's tunnel sync, run with the API's settings:
//   node dist/labs/tunnel-cli.js     prints a [Peer] block for every joined node that isn't removed
// The sync puts them after the hub's own [Interface] and applies them with `wg syncconf`.
const config = loadConfig();
const sql = createSql(config.databaseUrl, { max: 1 });
try {
  process.stdout.write(peersConfig(await tunnelPeers(sql)));
} finally {
  await sql.end();
}

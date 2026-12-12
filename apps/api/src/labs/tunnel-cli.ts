/** The hub's peers for the lab tunnel sync: one [Peer] block per joined node, with its preshared key (ADR 0213, 0609). */
// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "../commons/pq-tls-boot.js";
import { loadConfig } from "../config.js";
import { createSql } from "../db/client.js";
import { peersConfig, tunnelPeers } from "./joins.js";

// The hub's peers (ADR 0213), for the main server's tunnel sync, run with the API's settings:
//   node dist/labs/tunnel-cli.js     prints a [Peer] block for every joined node that isn't removed, with its
//                                    preshared key (ADR 0609), opened with the master key
// The sync puts them after the hub's own [Interface] and applies them with `wg syncconf`.
const config = loadConfig();
const sql = createSql(config.databaseUrl, { max: 1 });
try {
  const peers = await tunnelPeers(sql, config.kmsMasterKey);
  process.stdout.write(peersConfig(peers));
  // Nodes without a preshared key are no peers any more (ADR 0617): said on stderr, the sync's journal keeps it.
  if (peers.left?.length)
    process.stderr.write(
      `lab tunnel: no preshared key, left out until they join again (Admin console → Lab nodes): ${peers.left.join(", ")}\n`,
    );
} finally {
  await sql.end();
}

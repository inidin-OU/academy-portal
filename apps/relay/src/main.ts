// First: the platform zone becomes Node's before anything reads a time (the portal's ADR 0535).
import { checkClock, platformTimeZone } from "./zone.js";
import { readFileSync } from "node:fs";
import { checkServerIdentity } from "node:tls";
import {
  applyPqTlsDefaults,
  databaseTlsProblem,
  flushHandshakesEvery,
  postgresTls,
  pruneHandshakes,
  storeHandshakes,
} from "@academy/pq-tls";
import postgres from "postgres";
import { hybridNodeKey, nodeKeyPair, parseExtraHosts, pgRelayStore, publicKeyOf } from "@academy/relay-protocol";
import { createRelay, relayServer, type Log } from "./server.js";

/**
 * A relay node (ADR 0334, docs/relay-nodes.md). `node dist/main.js keygen` prints a new node key;
 * without arguments it runs the node with the settings below (from /etc/academy/relay.env).
 */
const env = process.env;
const BEAT_MS = 15_000;

function log(level: "info" | "warn" | "error"): (o: object, msg: string) => void {
  return (o, msg) => {
    const line = JSON.stringify({ level, time: new Date().toISOString(), msg, ...o });
    if (level === "error") console.error(line);
    else console.log(line);
  };
}
const logger: Log = { info: log("info"), warn: log("warn"), error: log("error") };
// TLS 1.3 and the post-quantum hybrid for every connection (the portal's ADR 0610), its fallbacks logged.
applyPqTlsDefaults((host, group) => logger.warn({ host, group }, "TLS without the post-quantum hybrid"));

function required(name: string): string {
  const v = env[name]?.trim();
  if (!v) {
    console.error(`${name} is required (docs/relay-nodes.md)`);
    process.exit(1);
  }
  return v;
}

/** Opens the relay database with the configured CA and the platform time zone. */
function connectDatabase() {
  // Its own database role (academy_relay): its node row and its sessions, nothing else.
  // A db server of its own (ADR 0428): its CA for this client only, never NODE_EXTRA_CA_CERTS (which would
  // trust it for every connection); the certificate is checked against it whatever sslmode the URL says.
  const caFile = env.RELAY_DATABASE_SSL_CA_FILE?.trim();
  // postgres.js passes no host for an IP address (Node would check against "localhost"): the URL's host.
  const dbUrl = required("RELAY_DATABASE_URL");
  // A database past this machine only with sslmode=verify-full, as the API checks at its start (ADR 0615); the relay
  // has no Redis.
  const tlsProblem = databaseTlsProblem("RELAY_DATABASE_URL", dbUrl);
  if (tlsProblem) {
    console.error(`${tlsProblem} (RELAY_DATABASE_SSL_CA_FILE for its CA; docs/relay-nodes.md)`);
    process.exit(1);
  }
  const dbHost = new URL(dbUrl).hostname.replace(/^\[(.*)\]$/, "$1");
  // TLS 1.3 with the post-quantum hybrid (ADR 0610); PostgreSQL 18 speaks only it on our server (ADR 0615).
  const ssl = caFile
    ? postgresTls({
        ca: readFileSync(caFile, "utf8"),
        rejectUnauthorized: true,
        checkServerIdentity: (_name: string, cert: Parameters<typeof checkServerIdentity>[1]) =>
          checkServerIdentity(dbHost, cert),
      })
    : undefined;
  return postgres(dbUrl, {
    max: 4,
    idle_timeout: 60,
    // Its node row is the console's (platform.relay_nodes, ADR 0477), its sessions the portal's: found wherever they are.
    // Its sessions count in the platform zone, set when they connect (ADR 0535).
    connection: { search_path: "public, platform", TimeZone: platformTimeZone },
    transform: { column: { from: postgres.toCamel, to: postgres.fromCamel } },
    ...(ssl ? { ssl } : {}),
  });
}

/** Writes the node's outgoing handshakes every five minutes for the console's post-quantum overview (ADR 0628). */
function flushHandshakes(sql: ReturnType<typeof connectDatabase>) {
  const run = (text: string, params: unknown[]) => sql.unsafe(text, params as never[]);
  return flushHandshakesEvery(
    async (records) => {
      await storeHandshakes(run, "relay", records);
      await pruneHandshakes(run);
    },
    (err) =>
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, "relay: TLS handshakes not written"),
  );
}

async function main() {
  if (process.argv[2] === "keygen") {
    console.log(`RELAY_NODE_KEY=${nodeKeyPair().privateKey}`);
    return;
  }
  const name = env.RELAY_NODE_NAME?.trim() || "main";
  const region = env.RELAY_REGION?.trim() || "eu";
  const publicUrl = required("RELAY_PUBLIC_URL").replace(/\/$/, "");
  if (!/^wss?:\/\/[^/?#]+$/.test(publicUrl)) {
    console.error("RELAY_PUBLIC_URL is the node's address for browsers, like wss://relay.example.com (no path)");
    process.exit(1);
  }
  const privateKey = required("RELAY_NODE_KEY");
  let publicKey: string;
  try {
    publicKey = publicKeyOf(privateKey);
  } catch {
    console.error("RELAY_NODE_KEY is not a node key: make one with `node dist/main.js keygen`");
    process.exit(1);
  }
  // A key from before ADR 0610 still opens what was sealed to it, but the API seals new sessions only to a hybrid key.
  if (!hybridNodeKey(privateKey))
    logger.warn(
      {},
      "RELAY_NODE_KEY is X25519 alone: no new sessions come here until it is the post-quantum one (node dist/main.js keygen; deploy/update.sh replaces it)",
    );
  const capacity = Math.max(1, Number(env.RELAY_CAPACITY ?? 50) || 50);
  const port = Number(env.RELAY_PORT ?? 4180) || 4180;
  const host = env.RELAY_HOST?.trim() || "127.0.0.1";
  const extraHosts = parseExtraHosts(env.RELAY_PROVIDER_HOSTS);

  const sql = connectDatabase();
  await checkClock(sql);
  const store = pgRelayStore(sql);
  let nodeId: string | null = null;
  const relay = createRelay({
    store,
    nodeId: () => nodeId,
    privateKey,
    extraHosts,
    capacity,
    maxPerUser: Number(env.RELAY_MAX_PER_USER ?? 3) || 3,
    maxWaitingPerAddress: Number(env.RELAY_MAX_WAITING_PER_ADDRESS ?? 4) || 4,
    log: logger,
  });
  const beat = async () => {
    nodeId = await store.beat({
      name,
      region,
      publicUrl,
      capacity,
      publicKey,
      version: env.RELAY_VERSION?.slice(0, 40) ?? null,
      active: relay.active(),
    });
  };
  await beat();
  const timer = setInterval(
    () =>
      void beat().catch((err: unknown) =>
        logger.error({ err: err instanceof Error ? err.message : String(err) }, "relay: heartbeat failed"),
      ),
    BEAT_MS,
  );
  const handshakes = flushHandshakes(sql);
  const server = relayServer(relay);
  server.listen(port, host, () => logger.info({ node: name, region, port, capacity }, "relay node listening"));

  const stop = async () => {
    clearInterval(timer);
    clearInterval(handshakes);
    await relay.close();
    server.close();
    await sql.end({ timeout: 5 });
    process.exit(0);
  };
  process.on("SIGTERM", () => void stop());
  process.on("SIGINT", () => void stop());
}

void main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

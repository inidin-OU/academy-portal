// The portal's connector host: runs the cloud connectors organisations chose (ADR 0016, ADR 0610).
import { connectorPaths } from "@academy/connector-protocol";
import { applyPqTlsDefaults, flushHandshakesEvery, type HandshakeRecord } from "@academy/pq-tls";
import { ConnectorRuntime, type Connector, type Log } from "@academy/connector-sdk";
import { createConfluence } from "@academy/connector-confluence";
import { createDrive } from "@academy/connector-gdrive";
import { createS3 } from "@academy/connector-s3";
import { createSharePoint } from "@academy/connector-sharepoint";

/**
 * The portal's connector host (ADR 0016): runs the connectors organisations chose to have the
 * portal run (cloud sources), each as its own runtime with its own channel, signed in with the
 * host's secret and the connector's id. Their settings, credentials included, come from the portal.
 * Connectors run here reach only public https addresses, over TLS 1.3 with the post-quantum
 * hybrid first (the portal's ADR 0610).
 */
applyPqTlsDefaults();
const portalUrl = (process.env.PORTAL_URL ?? "http://127.0.0.1:4000").replace(/\/$/, "");
const secret = process.env.CONNECTOR_HOST_SECRET;
if (!secret) {
  console.error("CONNECTOR_HOST_SECRET is not set (the same value as in the API's settings)");
  process.exit(2);
}

/** Sends the host's outgoing handshakes to the portal, which writes them for the post-quantum overview (ADR 0628). */
async function reportHandshakes(records: HandshakeRecord[]) {
  if (!records.length) return;
  const res = await fetch(`${portalUrl}${connectorPaths.tlsHandshakes}`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify(records),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`the portal answered ${res.status}`);
}
flushHandshakesEvery(reportHandshakes, (err) =>
  console.warn(`connector host: TLS handshakes not reported: ${String(err)}`),
);

// Development only: a local S3 (MinIO) or Graph stand-in.
const reach = { publicOnly: process.env.CONNECTOR_HOST_REACH_PRIVATE !== "true" };

const kinds: Record<string, Connector> = {
  "academy.sharepoint": createSharePoint({ reach }),
  "academy.s3": createS3({ reach }),
  "academy.gdrive": createDrive({ reach }),
  "academy.confluence": createConfluence({ reach }),
};

const logFor = (id: string): Log => ({
  info: (msg, extra) => console.log(`[${id}] ${msg}`, extra ?? ""),
  warn: (msg, extra) => console.warn(`[${id}] ${msg}`, extra ?? ""),
  error: (msg, extra) => console.error(`[${id}] ${msg}`, extra ?? ""),
});

const running = new Map<string, ConnectorRuntime>();

/** Starts what the portal lists, stops what it no longer does. */
async function reconcile() {
  const res = await fetch(`${portalUrl}${connectorPaths.hosted}`, {
    headers: { authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`the portal answered ${res.status}`);
  const { connectors } = (await res.json()) as { connectors: { id: string; type: string }[] };
  const wanted = new Set(connectors.map((c) => c.id));
  for (const [id, runtime] of running) {
    if (!wanted.has(id) || runtime.closedFor) {
      running.delete(id);
      await runtime.stop();
      console.log(`[${id}] stopped`);
    }
  }
  for (const c of connectors) {
    const kind = kinds[c.type];
    if (running.has(c.id) || !kind) continue;
    const runtime = new ConnectorRuntime(kind, {
      portalUrl,
      auth: { hostSecret: secret!, connectorId: c.id },
      local: {},
      hostname: "portal",
      log: logFor(c.id),
    });
    running.set(c.id, runtime);
    await runtime.start().catch((err) => {
      running.delete(c.id);
      console.error(`[${c.id}] could not start: ${String(err)}`);
    });
  }
}

const round = () => reconcile().catch((err) => console.error(`connector host: ${String(err)}`));
await round();
const timer = setInterval(round, 60_000);
console.log(`connector host runs against ${portalUrl} (${Object.keys(kinds).join(", ")})`);

const stop = async () => {
  clearInterval(timer);
  await Promise.allSettled([...running.values()].map((r) => r.stop()));
  process.exit(0);
};
process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());

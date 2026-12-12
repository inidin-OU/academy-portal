// Starts a connector from its environment, with post-quantum TLS for every connection it opens.
import { hostname } from "node:os";
import { applyPqTlsDefaults } from "@academy/pq-tls";
import type { Connector } from "./define";
import { localSettings } from "./local";
import { ConnectorRuntime } from "./runtime";

/**
 * Starts a connector from its environment: PORTAL_URL (the portal's API address), CONNECTOR_TOKEN,
 * its local settings (CONNECTOR_<KEY> or connector.json) and, to read files where they are,
 * DOCLING_URL and DOCLING_API_KEY. Stops on SIGINT/SIGTERM. Every connection it opens speaks
 * TLS 1.3 with the post-quantum hybrid first (the portal's ADR 0610).
 */
export async function runFromEnvironment(
  connector: Connector,
  env: NodeJS.ProcessEnv = process.env,
): Promise<ConnectorRuntime> {
  applyPqTlsDefaults();
  const portalUrl = env.PORTAL_URL;
  const token = env.CONNECTOR_TOKEN;
  if (!portalUrl || !token) {
    console.error(
      "Set PORTAL_URL (the portal's API address, e.g. https://api.academy.example.com) and CONNECTOR_TOKEN (shown when the connector was added in the portal).",
    );
    process.exit(2);
  }
  const runtime = new ConnectorRuntime(connector, {
    portalUrl,
    auth: { token },
    local: localSettings(connector.manifest, env),
    docling: env.DOCLING_URL ? { url: env.DOCLING_URL, apiKey: env.DOCLING_API_KEY ?? null } : null,
    hostname: env.CONNECTOR_HOSTNAME ?? hostname(),
  });
  const stop = () => void runtime.stop().then(() => process.exit(0));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  await runtime.start();
  console.log(`${connector.manifest.name.en} ${connector.manifest.version} runs against ${portalUrl}`);
  return runtime;
}

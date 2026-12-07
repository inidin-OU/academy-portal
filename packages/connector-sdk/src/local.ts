import { readFileSync } from "node:fs";
import type { ConnectorManifest } from "@academy/connector-protocol";

/** `rootPath` → CONNECTOR_ROOT_PATH */
export const envName = (key: string) => `CONNECTOR_${key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase()}`;

/**
 * The settings set where the connector runs: environment variables (CONNECTOR_<KEY>) win over the
 * `settings` of a JSON file (CONNECTOR_CONFIG, default ./connector.json). Only the manifest's local
 * fields are read; the portal learns whether each is set, never its value.
 */
export function localSettings(
  manifest: ConnectorManifest,
  env: NodeJS.ProcessEnv = process.env,
): Record<string, unknown> {
  let file: Record<string, unknown> = {};
  const path = env.CONNECTOR_CONFIG ?? "connector.json";
  try {
    file = ((JSON.parse(readFileSync(path, "utf8")) as { settings?: Record<string, unknown> }).settings ??
      {}) as Record<string, unknown>;
  } catch (err) {
    if (env.CONNECTOR_CONFIG)
      throw new Error(`${path} could not be read: ${err instanceof Error ? err.message : String(err)}`);
  }
  const out: Record<string, unknown> = {};
  for (const f of manifest.settings.filter((f) => f.scope === "local")) {
    const v = env[envName(f.key)] ?? file[f.key];
    if (v !== undefined && v !== "") out[f.key] = v;
  }
  return out;
}

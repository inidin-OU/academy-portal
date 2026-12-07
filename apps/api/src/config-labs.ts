/** The code lab's settings (workers, preview, remote lab nodes) and the Git area's: one part of `Config`. */
import { labNodesOf } from "./config-lab-nodes.js";

/** The settings of the lab and the Git area, as config.ts has parsed them. */
interface LabsEnv {
  PUBLIC_API_URL: string;
  LAB_WORKERS: number;
  PREVIEW_DOMAIN?: string;
  PREVIEW_PORT: number;
  PREVIEW_CERTIFICATES: "wildcard-manual" | "wildcard-auto" | "single";
  PREVIEW_CERT_SOCKET: string;
  LAB_TUNNEL_ENDPOINT?: string;
  LAB_TUNNEL_HUB_KEY?: string;
  LAB_TUNNEL_NETWORK: string;
  LAB_TUNNEL_API_PORT: number;
  LAB_DOOR_URL?: string;
  LAB_DOOR_CA_FILE?: string;
  GIT_SERVER: "off" | "local" | "container";
  GIT_ROOT: string;
  GIT_CONTAINER: string;
  LAB_DOCKER: string;
  GIT_GATE?: string;
  GIT_PUBLIC_URL?: string;
}

/** `labs` and `git`: the lab's policy defaults, its preview and nodes, and where the Git area runs. */
export function labSettings(parsed: LabsEnv) {
  return {
    labs: {
      workers: parsed.LAB_WORKERS,
      // The lab policy: the console's (operator/settings.ts), these its defaults.
      maxActivePerUser: 3,
      preview: (parsed.PREVIEW_DOMAIN
        ? {
            domain: parsed.PREVIEW_DOMAIN,
            port: parsed.PREVIEW_PORT,
            certificates: parsed.PREVIEW_CERTIFICATES,
            certSocket: parsed.PREVIEW_CERT_SOCKET,
          }
        : null) as {
        domain: string;
        port: number;
        certificates?: "wildcard-manual" | "wildcard-auto" | "single";
        certSocket?: string;
      } | null,
      ...labNodesOf(parsed),
      dailyRunsPerUser: 300,
      externalLearners: "auto" as "true" | "false" | "auto",
    },
    git: {
      server: parsed.GIT_SERVER,
      root: parsed.GIT_ROOT,
      container: parsed.GIT_CONTAINER,
      docker: parsed.LAB_DOCKER,
      gate: parsed.GIT_GATE || null,
      publicUrl: (parsed.GIT_PUBLIC_URL ?? `${parsed.PUBLIC_API_URL}/git`).replace(/\/$/, ""),
    },
  };
}

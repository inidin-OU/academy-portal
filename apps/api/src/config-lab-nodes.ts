/** The settings by which remote lab nodes reach this API, as config.ts has parsed them. */
interface LabNodeSettings {
  LAB_TUNNEL_ENDPOINT?: string | undefined;
  LAB_TUNNEL_HUB_KEY?: string | undefined;
  LAB_TUNNEL_NETWORK: string;
  LAB_TUNNEL_API_PORT: number;
  LAB_DOOR_URL?: string | undefined;
  LAB_DOOR_CA_FILE?: string | undefined;
}

/** How remote lab nodes reach this API (ADR 0213): the tunnel and the door. */
export function labNodesOf(parsed: LabNodeSettings) {
  return {
    tunnel:
      parsed.LAB_TUNNEL_ENDPOINT && parsed.LAB_TUNNEL_HUB_KEY
        ? {
            endpoint: parsed.LAB_TUNNEL_ENDPOINT,
            hubKey: parsed.LAB_TUNNEL_HUB_KEY,
            network: parsed.LAB_TUNNEL_NETWORK,
            apiPort: parsed.LAB_TUNNEL_API_PORT,
          }
        : null,
    door:
      parsed.LAB_DOOR_URL && parsed.LAB_DOOR_CA_FILE
        ? { url: parsed.LAB_DOOR_URL, caFile: parsed.LAB_DOOR_CA_FILE }
        : null,
  };
}

/** The knowledge sources' settings as config.ts has read and checked them from the environment. */
export interface KnowledgeEnv {
  DOCLING_URL?: string;
  DOCLING_API_KEY?: string;
  DOCLING_LARGE_URL?: string;
  NAMES_URL?: string;
  NAMES_API_KEY?: string;
  CLAMD_SOCKET?: string;
  KNOWLEDGE_WORKERS: number;
  KNOWLEDGE_MAX_FILE_MB: number;
  CONNECTOR_HOST_SECRET?: string;
  KNOWLEDGE_VECTORS: "on" | "off";
}

const address = (url: string | undefined) => (url ? url.replace(/\/$/, "") : null);

/** `config.knowledge`: the document reader, the name finder (ADR 0470), the scanner and the limits. */
export function knowledgeSettings(env: KnowledgeEnv) {
  return {
    doclingUrl: address(env.DOCLING_URL),
    doclingApiKey: env.DOCLING_API_KEY ?? null,
    doclingLargeUrl: address(env.DOCLING_LARGE_URL),
    namesUrl: address(env.NAMES_URL),
    namesApiKey: env.NAMES_API_KEY ?? null,
    clamdSocket: env.CLAMD_SOCKET ?? null,
    workers: env.KNOWLEDGE_WORKERS,
    maxFileBytes: env.KNOWLEDGE_MAX_FILE_MB * 1024 * 1024,
    /** An organisation's limits unless it has its own (ADR 0022): the console's defaults (operator/settings.ts), these its defaults. */
    limits: { documents: 5000, storageMb: 1024, fileReadsPerDay: 500 },
    hostSecret: env.CONNECTOR_HOST_SECRET ?? null,
    vectors: env.KNOWLEDGE_VECTORS === "on",
  };
}

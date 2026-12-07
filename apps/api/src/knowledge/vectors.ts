import type { Sql } from "../db/client.js";

/** How long "no pgvector" is believed before asking again. */
const RECHECK_MS = 10 * 60_000;

/**
 * Whether vectors can be stored and searched: pgvector is installed (deploy/update.sh creates the
 * extension) and the vector tables exist. Without it, knowledge search is full text only. The
 * tables are (re)made when this is first asked, and "no" is asked again every few minutes, so
 * installing pgvector later takes effect without a restart.
 */
export class VectorStore {
  private ready: Promise<boolean> | null = null;

  constructor(
    private readonly sql: Sql,
    private readonly enabled: boolean,
    private readonly recheckMs = RECHECK_MS,
  ) {}

  available(): Promise<boolean> {
    if (!this.enabled) return Promise.resolve(false);
    if (!this.ready) {
      this.ready = this.sql<{ ok: boolean }[]>`select knowledge_vectors_setup() as ok`
        .then(([row]) => row?.ok === true)
        .catch(() => false);
      void this.ready.then((ok) => {
        if (!ok) setTimeout(() => (this.ready = null), this.recheckMs).unref();
      });
    }
    return this.ready;
  }
}

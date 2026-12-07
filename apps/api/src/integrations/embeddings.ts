import { EMBEDDINGS_BASE, type AiScope } from "../ai/connections.js";
import type { ServedBy } from "../ai/provider.js";
import type { AiRouter } from "../ai/resolver.js";
import { ProviderError, outboundFetch } from "./http.js";

/** Where an organisation's embeddings are when it names no server: OpenAI. */
export const OPENAI_EMBEDDINGS_URL = "https://api.openai.com";
export const DEFAULT_EMBEDDINGS_MODEL = "text-embedding-3-small";
/** Texts per request. */
const BATCH = 64;

interface Reply {
  data?: { embedding: number[]; index?: number }[];
  model?: string;
  usage?: { prompt_tokens?: number; total_tokens?: number };
}

/**
 * An OpenAI-compatible embeddings API (`/v1/embeddings`): OpenAI, Mistral, or an organisation's own
 * server (Ollama, Text Embeddings Inference, LocalAI, …). A self-hosted server may need no key.
 */
export class EmbeddingsClient {
  readonly url: string;

  constructor(
    private readonly opts: { url: string; apiKey?: string; model: string; timeoutMs?: number; servedBy?: ServedBy },
  ) {
    const base = opts.url.replace(/\/$/, "");
    this.url = `${base}${base.endsWith("/v1") ? "" : "/v1"}/embeddings`;
  }

  get model(): string {
    return this.opts.model;
  }

  /** The connection and model behind it, for the cost record (ADR 0109). */
  get servedBy(): ServedBy | undefined {
    return this.opts.servedBy;
  }

  /** The host, for usage records and the settings card. */
  get host(): string {
    return new URL(this.url).host;
  }

  /** Vectors for the texts, in their order, and the tokens the provider counted. */
  async embed(texts: string[]): Promise<{ vectors: number[][]; tokens: number }> {
    const vectors: number[][] = [];
    let tokens = 0;
    for (let i = 0; i < texts.length; i += BATCH) {
      const input = texts.slice(i, i + BATCH);
      let res: Response;
      try {
        res = await outboundFetch(this.url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(this.opts.apiKey ? { authorization: `Bearer ${this.opts.apiKey}` } : {}),
          },
          body: JSON.stringify({ model: this.opts.model, input }),
          signal: AbortSignal.timeout(this.opts.timeoutMs ?? 60_000),
        });
      } catch (err) {
        throw new ProviderError(
          "Embeddings",
          0,
          `the server could not be reached: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      const text = await res.text();
      if (!res.ok) throw new ProviderError("Embeddings", res.status, text.slice(0, 300) || res.statusText);
      const reply = JSON.parse(text) as Reply;
      const data = [...(reply.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      if (data.length !== input.length || data.some((d) => !Array.isArray(d.embedding) || !d.embedding.length)) {
        throw new ProviderError("Embeddings", 502, "the server answered without a vector for every text");
      }
      vectors.push(...data.map((d) => d.embedding));
      tokens += reply.usage?.prompt_tokens ?? reply.usage?.total_tokens ?? 0;
    }
    return { vectors, tokens };
  }
}

/** Checks the server answers with this key and model; returns the vectors' dimension. */
export async function checkEmbeddings(opts: { url: string; apiKey?: string; model: string }): Promise<number> {
  const { vectors } = await new EmbeddingsClient({ ...opts, timeoutMs: 30_000 }).embed(["ping"]);
  return vectors[0]!.length;
}

/**
 * The embeddings of a scope (ADR 0109): an organisation's (its connections' model for
 * `embeddings`), or the platform's for its shared knowledge. An organisation gets no default from
 * the platform, as the vectors stay tied to the model they were made with.
 */
export class EmbeddingsResolver {
  constructor(private readonly deps: { router: AiRouter }) {}

  forTenant(tenantId: string): Promise<EmbeddingsClient | null> {
    return this.forScope(tenantId);
  }

  async forScope(scope: AiScope): Promise<EmbeddingsClient | null> {
    const link = await this.deps.router.embeddingsLink(scope);
    if (!link) return null;
    const url = link.endpoint ?? EMBEDDINGS_BASE[link.vendor] ?? OPENAI_EMBEDDINGS_URL;
    const servedBy = {
      modelId: link.modelId,
      connectionId: link.connectionId,
      inputPrice: link.inputPrice,
      outputPrice: link.outputPrice,
    };
    return new EmbeddingsClient({ url, apiKey: link.apiKey ?? undefined, model: link.model, servedBy });
  }
}

/** Cosine-ready: scaled to length 1 (the document vector is the mean of its passages'). */
export function normalise(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

/** pgvector's text form. */
export const vectorLiteral = (v: number[]) => `[${v.map((x) => (Number.isFinite(x) ? x : 0)).join(",")}]`;

import { createHash } from "node:crypto";
import type { Tx } from "../db/client.js";
import { providerCall, ProviderError, type Call } from "./http.js";

export interface DeepLLanguage {
  language: string;
  name: string;
  supports_formality?: boolean;
}

export interface TranslateOptions {
  target: string;
  source?: string | null;
  formality?: "default" | "more" | "less" | "prefer_more" | "prefer_less";
  /** Words around the text that help with ambiguous terms (not translated, not billed). */
  context?: string;
  /** XML: text between <x> tags stays as is (code, links). */
  xml?: boolean;
  /** DeepL's model for the best translation rather than the fastest (`model_type: quality_optimized`). */
  quality?: boolean;
}

/** DeepL takes at most 50 texts and 128 KiB per request. */
const BATCH_TEXTS = 50;
const BATCH_BYTES = 100 * 1024;

/**
 * DeepL API v2: text and document translation, languages and usage. Free keys end in ":fx" and use
 * api-free.deepl.com; `baseUrl` overrides both (test doubles).
 */
export class DeepL {
  private readonly base: string;

  constructor(
    private readonly apiKey: string,
    baseUrl: string | null,
  ) {
    this.base = baseUrl ?? (apiKey.trim().endsWith(":fx") ? "https://api-free.deepl.com" : "https://api.deepl.com");
  }

  private call<T>(path: string, call: Call = {}): Promise<T> {
    return providerCall<T>("DeepL", `${this.base}${path}`, { authorization: `DeepL-Auth-Key ${this.apiKey}` }, call);
  }

  /** Characters used and allowed in this billing period (also checks the key). */
  usage() {
    return this.call<{ character_count?: number; character_limit?: number }>("/v2/usage");
  }

  languages(type: "source" | "target") {
    return this.call<DeepLLanguage[]>(`/v2/languages?type=${type}`);
  }

  /** Translates texts in order; splits into requests DeepL accepts. */
  async translate(texts: string[], opts: TranslateOptions): Promise<{ text: string; detected: string | null }[]> {
    const out: { text: string; detected: string | null }[] = [];
    let batch: string[] = [];
    let bytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      const res = await this.call<{ translations: { text: string; detected_source_language?: string }[] }>(
        "/v2/translate",
        {
          body: {
            text: batch,
            target_lang: opts.target,
            ...(opts.source ? { source_lang: opts.source } : {}),
            ...(opts.formality && opts.formality !== "default" ? { formality: opts.formality } : {}),
            ...(opts.context ? { context: opts.context } : {}),
            ...(opts.xml ? { tag_handling: "xml", ignore_tags: ["x"] } : {}),
            ...(opts.quality ? { model_type: "quality_optimized" } : {}),
            preserve_formatting: true,
          },
          timeoutMs: 120_000,
        },
      );
      if (res.translations.length !== batch.length)
        throw new ProviderError("DeepL", 502, "DeepL answered with a different number of texts");
      out.push(...res.translations.map((t) => ({ text: t.text, detected: t.detected_source_language ?? null })));
      batch = [];
      bytes = 0;
    };
    for (const text of texts) {
      const size = Buffer.byteLength(text);
      if (batch.length >= BATCH_TEXTS || (batch.length && bytes + size > BATCH_BYTES)) await flush();
      batch.push(text);
      bytes += size;
    }
    await flush();
    return out;
  }

  /** Starts a document translation; the key is needed to ask about it and to fetch the result. */
  uploadDocument(
    file: Buffer,
    filename: string,
    contentType: string,
    opts: { target: string; source?: string | null; formality?: TranslateOptions["formality"] },
  ) {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(file)], { type: contentType }), filename);
    form.append("target_lang", opts.target);
    if (opts.source) form.append("source_lang", opts.source);
    if (opts.formality && opts.formality !== "default") form.append("formality", opts.formality);
    return this.call<{ document_id: string; document_key: string }>("/v2/document", {
      raw: form,
      timeoutMs: 10 * 60_000,
    });
  }

  documentStatus(id: string, key: string) {
    return this.call<{
      status: "queued" | "translating" | "done" | "error";
      seconds_remaining?: number;
      billed_characters?: number;
      error_message?: string;
    }>(`/v2/document/${encodeURIComponent(id)}`, { body: { document_key: key } });
  }

  /** The translated file (once; DeepL deletes it after download). */
  async documentResult(id: string, key: string): Promise<Buffer> {
    let res: Response;
    try {
      res = await fetch(`${this.base}/v2/document/${encodeURIComponent(id)}/result`, {
        method: "POST",
        headers: { authorization: `DeepL-Auth-Key ${this.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ document_key: key }),
        signal: AbortSignal.timeout(10 * 60_000),
      });
    } catch (err) {
      throw new ProviderError(
        "DeepL",
        0,
        `DeepL could not be reached: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (!res.ok)
      throw new ProviderError("DeepL", res.status, (await res.text()).slice(0, 300) || `DeepL answered ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
}

const cacheKey = (text: string, opts: TranslateOptions) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        opts.source ?? "",
        opts.target,
        opts.formality ?? "default",
        opts.xml ? 1 : 0,
        opts.context ?? "",
        text,
      ]),
    )
    .digest("hex");

/**
 * Translates with a per-organisation cache: a text already translated the same way costs nothing
 * again (course copies made twice, the same option text in many questions, …).
 */
export async function translateCached(
  tx: Tx,
  tenantId: string,
  deepl: DeepL,
  texts: string[],
  opts: TranslateOptions,
): Promise<string[]> {
  const result: (string | null)[] = texts.map((t) => (t.trim() ? null : t));
  const keys = texts.map((t) => cacheKey(t, opts));
  const wanted = [...new Set(keys.filter((_, i) => result[i] === null))];
  if (wanted.length) {
    const hits = await tx<
      { hash: string; text: string }[]
    >`select hash, text from translation_cache where hash in ${tx(wanted)}`;
    const known = new Map(hits.map((h) => [h.hash, h.text]));
    keys.forEach((k, i) => {
      if (result[i] === null && known.has(k)) result[i] = known.get(k)!;
    });
  }
  const missing = [...new Set(texts.filter((_, i) => result[i] === null))];
  if (missing.length) {
    const translated = await deepl.translate(missing, opts);
    const map = new Map(missing.map((t, i) => [t, translated[i]!.text]));
    for (const [source, text] of map) {
      await tx`
        insert into translation_cache (tenant_id, hash, text) values (${tenantId}, ${cacheKey(source, opts)}, ${text})
        on conflict (tenant_id, hash) do nothing
      `;
    }
    texts.forEach((t, i) => {
      if (result[i] === null) result[i] = map.get(t)!;
    });
  }
  return result as string[];
}

const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unescapeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/**
 * Markdown, block by block: code blocks stay as they are; inline code, link and picture addresses and raw
 * HTML are protected from translation. A picture's description is translated, as a link's words are (ADR 0562).
 * Returns the parts to translate and how to put them back.
 */
export function markdownParts(markdown: string): { parts: string[]; join: (translated: string[]) => string } {
  const blocks = markdown.split(/(\n{2,})/);
  const parts: string[] = [];
  const plan: ({ keep: string } | { part: number })[] = [];
  let inFence = false;
  for (const block of blocks) {
    const fences = (block.match(/^\s*(```|~~~)/gm) ?? []).length;
    if (inFence || /^\s*(```|~~~)/.test(block) || !block.trim() || /^\s*(---|\*\*\*|___)\s*$/.test(block)) {
      plan.push({ keep: block });
      if (fences % 2 === 1) inFence = !inFence;
      continue;
    }
    // Protected pieces become <x>…</x>, which DeepL leaves alone (ignore_tags).
    const protectedText = escapeXml(block).replace(
      /(\\[\\`*_{}[\]()#+\-.!|~]|`[^`\n]+`|!\[|\]\([^)]*\)|&lt;\/?[a-zA-Z][^\n]*?&gt;|https?:\/\/\S+)/g,
      (m) => `<x>${m}</x>`,
    );
    plan.push({ part: parts.length });
    parts.push(markdownSigns(protectedText));
  }
  return {
    parts,
    join: (translated) =>
      plan
        .map((p) => ("keep" in p ? p.keep : unescapeXml(fromTags(translated[p.part]!).replace(/<\/?x>/g, ""))))
        .join(""),
  };
}

const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const LINE_SIGNS = /^(\s*(?:#{1,6}\s+|&gt;\s?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)+)/;

/**
 * DeepL gets the words without Markdown's signs (ADR 0556): a line's heading, list or quote sign and a
 * table's pipes and rule are protected (<x>), bold and italic become <b> and <i>, which DeepL moves
 * with the words they belong to. Works on text whose other protected pieces are <x> already.
 */
function markdownSigns(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      if (TABLE_RULE.test(line)) return `<x>${line}</x>`;
      const row = /^\s*\|/.test(line);
      const marked = line.replace(LINE_SIGNS, (m) => `<x>${m}</x>`);
      // Only outside the protected pieces.
      return marked
        .split(/(<x>[\s\S]*?<\/x>)/)
        .map((piece) => {
          if (piece.startsWith("<x>")) return piece;
          let out = piece
            .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, "<b>$2</b>")
            .replace(/(^|[^*\w])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\*)/g, "$1<i>$2</i>")
            .replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/g, "$1<i>$2</i>");
          if (row) out = out.replace(/\s*\|\s*/g, (m) => `<x>${m}</x>`);
          return out;
        })
        .join("");
    })
    .join("\n");
}

/** DeepL's <b> and <i> back to Markdown; spaces it put inside a tag go outside the signs. */
const fromTags = (s: string) =>
  s
    .replace(/<b>(\s*)/gi, "$1**")
    .replace(/(\s*)<\/b>/gi, "**$1")
    .replace(/<i>(\s*)/gi, "$1*")
    .replace(/(\s*)<\/i>/gi, "*$1");

/** Translates Markdown (lesson texts) with the cache. */
export async function translateMarkdown(
  tx: Tx,
  tenantId: string,
  deepl: DeepL,
  markdown: string,
  opts: Omit<TranslateOptions, "xml">,
): Promise<string> {
  const { parts, join } = markdownParts(markdown);
  return join(await translateCached(tx, tenantId, deepl, parts, { ...opts, xml: true }));
}

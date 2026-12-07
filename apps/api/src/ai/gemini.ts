import {
  RefusalError,
  jsonSignal,
  type JsonRequest,
  type JsonResult,
  type LlmProvider,
  type RawCitation,
  type TutorRequest,
  type TutorResult,
  type Usage,
} from "./provider.js";
import {
  CITATION_RULES,
  CitationStream,
  flattenConversation,
  generateValidatedJson,
  jsonRules,
  requestBlocks,
  turnParts,
  type ChatTurn,
} from "./text-citations.js";
import { citationVersion, promptVersion, schemaVersion } from "./run-info.js";
import { providerError, sseData } from "./sse.js";

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    cachedContentTokenCount?: number;
    thoughtsTokenCount?: number;
  };
  modelVersion?: string;
}

/** Finish reasons that mean Gemini declined to answer rather than finished. */
/** Room for an answer: not every model of these vendors takes more, so a longer one goes to a model that does (the router falls back). */
const OUTPUT_LIMIT = 16_000;
const BLOCKED = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "IMAGE_SAFETY"]);

const toUsage = (u: GeminiResponse["usageMetadata"]): Usage => {
  const cached = u?.cachedContentTokenCount ?? 0;
  return {
    inputTokens: (u?.promptTokenCount ?? 0) - cached,
    // Thinking tokens are billed as output.
    outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
    cacheReadTokens: cached,
    cacheWriteTokens: 0,
    // Gemini charges a quarter of the input price for cached tokens.
    cacheReadShare: 0.25,
  };
};

/** Google Gemini through the Generative Language API (generateContent / streamGenerateContent). */
export class GeminiProvider implements LlmProvider {
  readonly name = "gemini" as const;
  private readonly baseUrl: string;

  constructor(private readonly opts: { apiKey: string; model: string; baseUrl?: string; fetch?: typeof fetch }) {
    this.baseUrl = (opts.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
  }

  private async post(
    method: "generateContent" | "streamGenerateContent",
    body: Record<string, unknown>,
    signal?: AbortSignal,
    model = this.opts.model,
  ) {
    const url = `${this.baseUrl}/models/${encodeURIComponent(model)}:${method}${method === "streamGenerateContent" ? "?alt=sse" : ""}`;
    const res = await (this.opts.fetch ?? fetch)(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": this.opts.apiKey },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw await providerError("gemini", res);
    return res;
  }

  private body(system: string, turns: ChatTurn[], extra: Record<string, unknown> = {}) {
    return {
      systemInstruction: { parts: [{ text: system }] },
      contents: turns.map((t) => ({
        role: t.role === "assistant" ? "model" : "user",
        // The sources and the request as parts of their own (ADR 0510), pictures inline after them (ADR 0398).
        parts: [
          ...turnParts(t).map((text) => ({ text })),
          ...(t.images ?? []).map((i) => ({
            inline_data: { mime_type: i.mediaType, data: i.data.toString("base64") },
          })),
        ],
      })),
      generationConfig: { maxOutputTokens: OUTPUT_LIMIT, ...extra },
    };
  }

  private static declined(r: GeminiResponse) {
    if (r.promptFeedback?.blockReason) throw new RefusalError(r.promptFeedback.blockReason);
    const reason = r.candidates?.[0]?.finishReason;
    if (reason && BLOCKED.has(reason)) throw new RefusalError(reason);
  }

  async streamTutor(
    req: TutorRequest,
    onText: (d: string) => void,
    onCitation: (c: RawCitation) => void,
  ): Promise<TutorResult> {
    const { turns, passages } = flattenConversation(req.history, req.turn);
    const res = await this.post("streamGenerateContent", this.body(req.system + CITATION_RULES, turns), req.signal);
    const cites = new CitationStream(passages, onText, onCitation);
    let last: GeminiResponse = {};
    let finish: string | null = null;
    for await (const data of sseData(res.body!)) {
      req.onProgress?.();
      const chunk = JSON.parse(data) as GeminiResponse;
      GeminiProvider.declined(chunk);
      for (const part of chunk.candidates?.[0]?.content?.parts ?? [])
        if (part.text && !part.thought) cites.push(part.text);
      finish = chunk.candidates?.[0]?.finishReason ?? finish;
      if (chunk.usageMetadata || chunk.modelVersion) last = { ...last, ...chunk };
    }
    const text = cites.end();
    return {
      content: cites.blocks,
      text,
      citations: cites.citations,
      stopReason: finish,
      model: last.modelVersion ?? this.opts.model,
      usage: toUsage(last.usageMetadata),
      run: {
        prompt: promptVersion(req.system),
        schema: citationVersion(CITATION_RULES),
        params: { maxOutputTokens: OUTPUT_LIMIT, stream: true },
      },
    };
  }

  async check(): Promise<void> {
    const res = await this.post(
      "generateContent",
      { contents: [{ role: "user", parts: [{ text: "ping" }] }], generationConfig: { maxOutputTokens: 16 } },
      AbortSignal.timeout(30_000),
    );
    await res.text();
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    // The stable part first (ADR 0414): Gemini caches a same beginning by itself.
    const base: ChatTurn[] = [
      {
        role: "user",
        text: req.prompt,
        blocks: requestBlocks(req),
        ...(req.images?.length ? { images: req.images } : {}),
      },
    ];
    const total: Usage = {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      cacheReadShare: 0.25,
    };
    const { value, reply } = await generateValidatedJson(
      req.schema,
      async (followUp) => {
        const res = await this.post(
          "generateContent",
          this.body(req.system + jsonRules(req.schema), [...base, ...followUp], {
            responseMimeType: "application/json",
          }),
          jsonSignal(req),
          req.model,
        );
        const r = (await res.json()) as GeminiResponse;
        GeminiProvider.declined(r);
        const u = toUsage(r.usageMetadata);
        total.inputTokens += u.inputTokens;
        total.outputTokens += u.outputTokens;
        total.cacheReadTokens += u.cacheReadTokens;
        const text = (r.candidates?.[0]?.content?.parts ?? [])
          .filter((p) => !p.thought)
          .map((p) => p.text ?? "")
          .join("");
        return {
          text,
          model: r.modelVersion ?? req.model ?? this.opts.model,
          stop: r.candidates?.[0]?.finishReason ?? null,
        };
      },
      OUTPUT_LIMIT,
    );
    return {
      value,
      model: reply.model,
      usage: total,
      stopReason: reply.stop,
      run: {
        prompt: promptVersion(req.system),
        schema: schemaVersion(req.schema),
        params: { maxOutputTokens: OUTPUT_LIMIT, responseMimeType: "application/json" },
      },
    };
  }
}

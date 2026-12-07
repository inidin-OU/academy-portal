/** A chain of models behind one provider: each asked in turn, failed ones paused, the fallbacks recorded. */
import type { ChainLink } from "./connections.js";
import {
  InvalidOutputError,
  RefusalError,
  ResourcesExhaustedError,
  type FellBack,
  type ModelAttempt,
  type JsonRequest,
  type JsonResult,
  type LlmProvider,
  type RawCitation,
  type ServedBy,
  type TutorRequest,
  type TutorResult,
} from "./provider.js";
import { gaveUp } from "./fell-back.js";
import type { OnOutage } from "./outages.js";
import { RawChatUnsupportedError, type RawChatRequest, type RawChatResult } from "./raw-chat.js";
import { CallTimeoutError, StreamStalledError, watchedJson, watchedStream, type StreamLimits } from "./stream-watch.js";

/** How long a model that failed is skipped: a minute, ten for a refused key, half an hour for an account out of credit. */
const PAUSE_MS = 60_000;
const PAUSE_AUTH_MS = 10 * 60_000;
const PAUSE_CREDIT_MS = 30 * 60_000;
/**
 * The provider account has no money left: HTTP 402, or the vendors' words for it (Anthropic: "credit
 * balance is too low", OpenAI: "insufficient_quota", Gemini and others: billing, quota).
 */
const CREDIT_GONE =
  /credit balance|insufficient[_ ]quota|exceeded your current quota|billing|payment required|out of credits?|quota exceeded|resource_exhausted.*quota/i;
/** The same by the vendors' codes, checked first (ADR 0527): OpenAI's, Anthropic's error type. */
const CREDIT_CODES = new Set(["insufficient_quota", "billing_error", "billing_not_active"]);
/** Whether the error says the account is out of credit. */
export const creditGone = (err: unknown): boolean => {
  const e = err as { status?: unknown; message?: unknown; code?: unknown; error?: { type?: unknown } } | null;
  if (e?.status === 402) return true;
  if (CREDIT_CODES.has(String(e?.code ?? "")) || CREDIT_CODES.has(String(e?.error?.type ?? ""))) return true;
  return typeof e?.message === "string" && CREDIT_GONE.test(e.message);
};
/**
 * On a rate limit (HTTP 429) a call waits and asks the same model again, this long before each new
 * try, before it falls back (ADR 0156): the next model of a task is often a dearer one.
 */
const RATE_LIMIT_WAITS = [2_000, 5_000, 10_000];
// OpenAI answers an account out of money with 429 too: that one doesn't pass by waiting.
const rateLimited = (err: unknown) => (err as { status?: unknown }).status === 429 && !creditGone(err);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Models that just failed, skipped for a while by every purpose that uses them on this node, so
 * one outage doesn't cost each request a timeout first.
 */
export class Breaker {
  private readonly until = new Map<string, number>();
  /** Models paused because their account is out of credit: a call skips them rather than trying them last. */
  private readonly broke = new Set<string>();

  trip(modelId: string, err: unknown): void {
    const status = (err as { status?: unknown }).status;
    const credit = creditGone(err);
    this.until.set(
      modelId,
      Date.now() + (credit ? PAUSE_CREDIT_MS : status === 401 || status === 403 ? PAUSE_AUTH_MS : PAUSE_MS),
    );
    if (credit) this.broke.add(modelId);
    else this.broke.delete(modelId);
  }

  /** Until when a model is skipped for want of credit, or null. */
  noCredit(modelId: string): Date | null {
    return this.broke.has(modelId) && this.paused(modelId) ? new Date(this.until.get(modelId)!) : null;
  }

  paused(modelId: string): boolean {
    const t = this.until.get(modelId);
    if (t === undefined) return false;
    if (t > Date.now()) return true;
    this.until.delete(modelId);
    this.broke.delete(modelId);
    return false;
  }

  /** For tests. */
  reset(): void {
    this.until.clear();
    this.broke.clear();
  }
}

/** The answer itself was wrong or refused, or the caller gave up: another model wouldn't help. */
const final = (err: unknown, signal?: AbortSignal) =>
  err instanceof RefusalError ||
  err instanceof InvalidOutputError ||
  signal?.aborted === true ||
  (err as { name?: unknown }).name === "AbortError";

/** An error in a few words, for the record of why a call fell back. */
const describe = (err: unknown) => {
  const e = err as { status?: unknown; name?: unknown; message?: unknown };
  return [
    typeof e.status === "number" ? `HTTP ${e.status}` : "",
    typeof e.name === "string" && e.name !== "Error" ? e.name : "",
    typeof e.message === "string" ? e.message : String(err),
  ]
    .filter(Boolean)
    .join(": ")
    .slice(0, 300);
};

/** Why a model was given up, for `fellBack`: the limit its watch struck (ADR 0544, 0545), or the error in a few words. */
const reason = (err: unknown) =>
  err instanceof StreamStalledError || err instanceof CallTimeoutError ? `${err.code}:${err.phase}` : describe(err);

/** Errors of the connection itself, by their code (Node, undici, the SDKs): no answer came at all. */
const NETWORK_NAMES = new Set(["TimeoutError", "APIConnectionError", "APIConnectionTimeoutError", "FetchError"]);
const networkFailure = (err: unknown): boolean => {
  const e = err as { code?: unknown; name?: unknown; cause?: { code?: unknown } } | null;
  const code = String(e?.code ?? e?.cause?.code ?? "");
  return /^(E[A-Z_]+|UND_ERR_[A-Z_]+|ABORT_ERR)$/.test(code) || NETWORK_NAMES.has(String(e?.name ?? ""));
};

/**
 * Why a model was given up, as a fixed code for the usage record (ADR 0546): never the provider's
 * words, which may quote the input. The limit its watch struck (ADR 0544, 0545), `invalid_output`,
 * `no_credit`, `rate_limited` (429 after the waits), `http_<status>`, `network`, else `error`.
 * `paused` is set where a paused model is put last, not here.
 */
export const fallbackCode = (err: unknown): string => {
  if (err instanceof StreamStalledError || err instanceof CallTimeoutError) return `${err.code}:${err.phase}`;
  if (err instanceof InvalidOutputError) return "invalid_output";
  if (creditGone(err)) return "no_credit";
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599)
    return status === 429 ? "rate_limited" : `http_${status}`;
  if (networkFailure(err)) return "network";
  return "error";
};

/** The error a call ends with, carrying every model's try so the caller can say which failed at what. */
const withAttempts = (err: unknown, attempts: ModelAttempt[]): unknown => {
  if (err && typeof err === "object") Object.defineProperty(err, "attempts", { value: attempts, configurable: true });
  return err;
};

/** The provider refused the request itself as malformed or too large: another model would too (ADR 0550). */
const agentsFault = (err: unknown) => [400, 413, 422].includes((err as { status?: unknown } | null)?.status as number);

/** One model of the chain with its provider. */
export interface RoutedLink {
  link: ChainLink;
  provider: LlmProvider;
}

/**
 * A purpose's models behind one provider (ADR 0109): the first that is neither paused nor over its
 * budget answers; when it fails, the next steps in. Models over budget or paused are tried last
 * rather than not at all. A stream only moves on while nothing of the answer was shown yet.
 */
export class RoutedProvider implements LlmProvider {
  readonly name: LlmProvider["name"];

  constructor(
    private readonly links: RoutedLink[],
    private readonly breaker: Breaker,
    /** Waits before asking a rate-limited model again (tests shorten them). */
    private readonly waits: readonly number[] = RATE_LIMIT_WAITS,
    /** invalidFallsBack: an answer that isn't usable JSON goes to the next model instead of failing (long structured answers). */
    private readonly opts: {
      invalidFallsBack?: boolean;
      /** How long a model's stream may stay silent (ADR 0544), also a streamed JSON answer (ADR 0545); without it, as long as the caller waits. */
      streamLimits?: (link: ChainLink) => StreamLimits | null;
      /** Every model of the task failed (ADR 0547): only the platform's chains report it. */
      onOutage?: OnOutage;
    } = {},
  ) {
    this.name = links[0]!.provider.name;
  }

  private order(): RoutedLink[] {
    const ready = this.links.filter((l) => !l.link.overBudget && !this.breaker.paused(l.link.modelId));
    return [...ready, ...this.links.filter((l) => !ready.includes(l))];
  }

  /** Every model failed: told where the chain reports it (the platform's, ADR 0547), else nowhere. */
  private outage(kind: "chat" | "json", fellBack: FellBack[]): void {
    this.opts.onOutage?.(kind, fellBack);
  }

  /** The platform's silence limits for this model's kind of server (ADR 0544), or none. */
  private silence(l: RoutedLink): StreamLimits | null {
    return this.opts.streamLimits?.(l.link) ?? null;
  }

  /** Asks one model until it answers, waiting out rate limits; any other error, or the last wait, is thrown. */
  private async withWaits<R>(ask: () => Promise<R>): Promise<R> {
    let result: R | undefined;
    for (let attempt = 0; !result; attempt++) {
      try {
        result = await ask();
      } catch (err) {
        // A rate limit passes: wait and ask the same model again before falling back (ADR 0156).
        if (!rateLimited(err) || attempt >= this.waits.length) throw err;
        await sleep(this.waits[attempt]!);
      }
    }
    return result;
  }

  private served(l: RoutedLink): ServedBy {
    return {
      modelId: l.link.modelId,
      connectionId: l.link.connectionId,
      inputPrice: l.link.inputPrice,
      outputPrice: l.link.outputPrice,
      cacheReadPrice: l.link.cacheReadPrice ?? null,
      cacheWritePrice: l.link.cacheWritePrice ?? null,
    };
  }

  async streamTutor(
    req: TutorRequest,
    onText: (delta: string) => void,
    onCitation: (c: RawCitation) => void,
  ): Promise<TutorResult> {
    let last: unknown;
    const fellBack: FellBack[] = [];
    for (const l of this.order()) {
      let shown = false;
      const show = (d: string) => ((shown = true), onText(d));
      // Under the platform's limits for this kind of server (ADR 0544): a model that stays silent is given up.
      const limits = this.opts.streamLimits?.(l.link);
      try {
        const result = limits
          ? await watchedStream(l.provider, req, show, onCitation, limits)
          : await l.provider.streamTutor(req, show, onCitation);
        const served = { ...this.served(l), ...(result.run ? { run: result.run } : {}) };
        // Which models failed before this one answered (ADR 0155, 0544), kept in ai_usage.fell_back (ADR 0546).
        return { ...result, servedBy: fellBack.length ? { ...served, fellBack } : served };
      } catch (err) {
        // Once text was shown, no other model steps in: the answer would start again or run on in another voice.
        if (final(err, req.signal) || shown) throw err;
        this.breaker.trip(l.link.modelId, err);
        fellBack.push(gaveUp(l.link, fallbackCode(err), reason(err)));
        last = err;
      }
    }
    this.outage("chat", fellBack);
    throw last;
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    let last: unknown;
    const fellBack: FellBack[] = [];
    const attempts: ModelAttempt[] = [];
    /** Models that failed for want of credit (or were skipped for it): when it is all of them, the call waits for money, it didn't fail. */
    let broke = 0;
    // Checked before asking: a model whose account ran out of credit is left out while it is paused,
    // the next steps in; a model paused for anything else is tried last. Either counts as falling back.
    const ask: RoutedLink[] = [];
    for (const l of this.order()) {
      const noCredit = this.breaker.noCredit(l.link.modelId);
      if (noCredit) {
        const error = `no credit left at its provider (skipped until ${noCredit.toISOString().slice(11, 16)} UTC)`;
        fellBack.push(gaveUp(l.link, "no_credit", error));
        attempts.push({ model: l.link.model, error });
        broke++;
      } else {
        if (this.breaker.paused(l.link.modelId))
          fellBack.push(gaveUp(l.link, "paused", "paused after an earlier failure"));
        ask.push(l);
      }
    }
    if (!ask.length) {
      this.outage("json", fellBack);
      throw new ResourcesExhaustedError(attempts);
    }
    for (const l of ask) {
      try {
        // A model named by the caller (a cheaper one for bulk work) only applies to the first.
        // Each ask under its limits (ADR 0545): the whole call, and silence where the provider streams its JSON.
        const ask = () =>
          watchedJson(l.provider, l === this.links[0] ? req : { ...req, model: undefined }, this.silence(l));
        const result = await this.withWaits(ask);
        // How it was asked goes with who answered into the usage record (ADR 0510).
        const served = { ...this.served(l), ...(result.run ? { run: result.run } : {}) };
        const before = fellBack.filter((f) => f.modelId !== l.link.modelId);
        return { ...result, servedBy: before.length ? { ...served, fellBack: before } : served };
      } catch (err) {
        const invalid = err instanceof InvalidOutputError && this.opts.invalidFallsBack === true;
        const error = reason(err);
        attempts.push({ model: l.link.model, error });
        if (final(err, req.signal) && !invalid) throw withAttempts(err, attempts);
        // A wrong answer isn't an outage: the model stays in service for others.
        if (!invalid) this.breaker.trip(l.link.modelId, err);
        if (creditGone(err)) broke++;
        // A paused model asked last that fails too counts once, with what it failed at.
        const paused = fellBack.findIndex((f) => f.modelId === l.link.modelId);
        if (paused >= 0) fellBack.splice(paused, 1);
        fellBack.push(gaveUp(l.link, fallbackCode(err), error));
        last = err;
      }
    }
    // Every model failed or was left out for want of credit: the chain is out (ADR 0547).
    this.outage("json", fellBack);
    if (broke === attempts.length) throw new ResourcesExhaustedError(attempts);
    throw withAttempts(last, attempts);
  }

  /**
   * The workplace lab's agent (ADR 0550): the first model that speaks the dialect answers; the next steps in
   * while nothing of a streamed answer went out. A request the provider refuses as wrong (4xx but a rate
   * limit) is the agent's, not the model's fault: it fails at once and pauses no model.
   */
  async chatRaw(req: RawChatRequest): Promise<RawChatResult> {
    let last: unknown = new RawChatUnsupportedError();
    const fellBack: FellBack[] = [];
    for (const l of this.order()) {
      if (!l.provider.chatRaw) continue;
      let sent = false;
      const onChunk =
        req.onChunk &&
        ((c: Parameters<NonNullable<RawChatRequest["onChunk"]>>[0]) => {
          sent = true;
          req.onChunk!(c);
        });
      try {
        const result = await l.provider.chatRaw({ ...req, onChunk });
        const served = { ...this.served(l), ...(result.run ? { run: result.run } : {}) };
        return { ...result, servedBy: fellBack.length ? { ...served, fellBack } : served };
      } catch (err) {
        if (final(err, req.signal) || sent || agentsFault(err)) throw err;
        this.breaker.trip(l.link.modelId, err);
        fellBack.push(gaveUp(l.link, fallbackCode(err), reason(err)));
        last = err;
      }
    }
    // Every model that speaks the dialect failed: an outage, as for the other calls (ADR 0547).
    if (fellBack.length) this.outage("chat", fellBack);
    throw last;
  }

  check(): Promise<void> {
    return this.links[0]!.provider.check();
  }
}

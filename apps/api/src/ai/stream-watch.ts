// The silence limits of a streamed AI answer (ADR 0544): a model that stays silent too long is given up.
import type { AiVendor } from "@academy/contracts";
import type { JsonRequest, JsonResult, LlmProvider, RawCitation, TutorRequest, TutorResult } from "./provider.js";
import type { Sql } from "../db/client.js";

/**
 * How long a streamed answer may stay silent (ADR 0544): until the model's first sign of output,
 * and between two of its events after that. A model that stays silent longer is given up; before
 * anything of the answer was shown, the next model of the task steps in.
 */
export interface StreamLimits {
  firstOutputMs: number;
  pauseMs: number;
}

export interface StreamingLimitsS {
  firstOutputS: number;
  pauseS: number;
}

/** The platform's setting (`platform_settings.aiStreaming`, edited in the admin console), per kind of server. */
export interface StreamingSetting {
  /** The vendors' own services: Anthropic, OpenAI, Gemini, Mistral. */
  cloud: StreamingLimitsS;
  /** An organisation's or the platform's own OpenAI-compatible server (vLLM, Ollama …). */
  ownServer: StreamingLimitsS;
}

export const STREAMING_SETTING_KEY = "aiStreaming";
export const STREAMING_LIMIT_MIN_S = 10;
export const STREAMING_LIMIT_MAX_S = 900;

/**
 * The defaults (ADR 0544). Cloud: the first event comes within seconds, but a model that thinks
 * shows nothing while it does (Anthropic's thinking text is left out, its pings never reach us),
 * so the pause is the longer one. Own server: reading a long context in on own hardware can take
 * minutes before the first token, after that it streams token by token.
 */
export const DEFAULT_STREAMING: StreamingSetting = {
  cloud: { firstOutputS: 120, pauseS: 180 },
  ownServer: { firstOutputS: 180, pauseS: 60 },
};

/** The setting as stored, made sound: whole seconds within 10–900, else the default. Pure. */
export function streamingSetting(value: unknown): StreamingSetting {
  const v = (value ?? {}) as Partial<Record<keyof StreamingSetting, Partial<Record<keyof StreamingLimitsS, unknown>>>>;
  const s = (n: unknown, fallback: number) =>
    typeof n === "number" && Number.isInteger(n) && n >= STREAMING_LIMIT_MIN_S && n <= STREAMING_LIMIT_MAX_S
      ? n
      : fallback;
  const kind = (k: keyof StreamingSetting): StreamingLimitsS => ({
    firstOutputS: s(v[k]?.firstOutputS, DEFAULT_STREAMING[k].firstOutputS),
    pauseS: s(v[k]?.pauseS, DEFAULT_STREAMING[k].pauseS),
  });
  return { cloud: kind("cloud"), ownServer: kind("ownServer") };
}

export async function readStreaming(sql: Sql): Promise<StreamingSetting> {
  const [row] = await sql<
    { value: unknown }[]
  >`select value from platform_settings where key = ${STREAMING_SETTING_KEY}`;
  return streamingSetting(row?.value);
}

/** The limits for a model of this vendor. */
export function limitsFor(setting: StreamingSetting, vendor: AiVendor): StreamLimits {
  const l = vendor === "compatible" ? setting.ownServer : setting.cloud;
  return { firstOutputMs: l.firstOutputS * 1000, pauseMs: l.pauseS * 1000 };
}

/** A streamed answer's model went silent for longer than its limit (ADR 0544). */
export class StreamStalledError extends Error {
  readonly code = "stream_stalled";
  constructor(
    /** first_output: nothing came at all; pause: it stopped after its first event. */
    readonly phase: "first_output" | "pause",
    /** Whether text of the answer had been handed on already (then no other model may step in). */
    readonly shown: boolean,
  ) {
    super(`stream_stalled:${phase}`);
    this.name = "StreamStalledError";
  }
}

/**
 * The timers a watch keeps (ADR 0544, 0545): each named limit aborts the call through `guard` and
 * rejects `expired` with the error its `make` builds when it strikes; the first that strikes wins.
 */
function watch<E extends Error>() {
  const guard = new AbortController();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let struck: E | null = null;
  let fail: (err: E) => void = () => {};
  const expired = new Promise<never>((_, reject) => (fail = reject));
  // swallow-ok: the limit's promise only marks a rejection as handled; race() passes it on
  expired.catch(() => {});
  return {
    guard,
    struck: () => struck,
    /** (Re)starts the limit `key`: after `ms` without another set, the call is given up. */
    set(key: string, ms: number, make: () => E) {
      clearTimeout(timers.get(key));
      timers.set(
        key,
        setTimeout(() => {
          if (struck) return;
          struck = make();
          guard.abort(struck);
          fail(struck);
        }, ms),
      );
    },
    /** The call under the watch: its own result, or the limit that struck (also when the provider doesn't listen to its signal). */
    async race<T>(running: Promise<T>): Promise<T> {
      // swallow-ok: the call's promise only marks a rejection as handled; the race below passes it on
      running.catch(() => {});
      try {
        return await Promise.race([running, expired]);
      } catch (err) {
        // The provider's own abort error after a limit struck: the limit is the reason.
        throw struck ?? err;
      } finally {
        for (const t of timers.values()) clearTimeout(t);
      }
    },
  };
}

/**
 * One model's streamed answer under the limits: every event the provider reports (onProgress, a
 * piece of text, a citation) restarts the pause; silence past a limit aborts the call and ends it
 * with StreamStalledError, also when the provider doesn't listen to its signal. Whatever the
 * model sends after that is dropped, so no text arrives twice. The caller's own abort stays as it is.
 */
export async function watchedStream(
  provider: LlmProvider,
  req: TutorRequest,
  onText: (delta: string) => void,
  onCitation: (c: RawCitation) => void,
  limits: StreamLimits,
): Promise<TutorResult> {
  const w = watch<StreamStalledError>();
  let shown = false;
  const progress = () => {
    if (!w.struck()) w.set("silence", limits.pauseMs, () => new StreamStalledError("pause", shown));
  };
  w.set("silence", limits.firstOutputMs, () => new StreamStalledError("first_output", shown));
  return w.race(
    provider.streamTutor(
      {
        ...req,
        signal: req.signal ? AbortSignal.any([req.signal, w.guard.signal]) : w.guard.signal,
        onProgress: progress,
      },
      (delta) => {
        if (w.struck()) return;
        progress();
        shown = true;
        onText(delta);
      },
      (c) => {
        if (w.struck()) return;
        progress();
        onCitation(c);
      },
    ),
  );
}

/** How long a JSON call may take in all when its caller set no limit (ADR 0545): the Anthropic SDK's own default. */
export const DEFAULT_JSON_TOTAL_MS = 10 * 60_000;

/** A JSON call ran past its limit (ADR 0545): in all, or silent while its answer streamed. */
export class CallTimeoutError extends Error {
  readonly code = "call_timeout";
  constructor(
    /** total: the call's whole time; first_output: nothing came at all; pause: it stopped after its first event. */
    readonly phase: "total" | "first_output" | "pause",
  ) {
    super(`call_timeout:${phase}`);
    this.name = "CallTimeoutError";
  }
}

/**
 * One model's JSON call under its limits (ADR 0545): the whole call (the caller's `timeoutMs`, else
 * ten minutes, over the SDK's own retries and the repair turns alike) and, for a provider that
 * streams its JSON (`jsonStreams`), the same silence limits as a streamed answer (ADR 0544). Past a
 * limit the call is aborted and ends with CallTimeoutError; an answer that comes after is dropped.
 */
export async function watchedJson<T>(
  provider: LlmProvider,
  req: JsonRequest<T>,
  silence: StreamLimits | null,
): Promise<JsonResult<T>> {
  const w = watch<CallTimeoutError>();
  w.set("total", req.timeoutMs ?? DEFAULT_JSON_TOTAL_MS, () => new CallTimeoutError("total"));
  const quiet = provider.jsonStreams ? silence : null;
  if (quiet) w.set("silence", quiet.firstOutputMs, () => new CallTimeoutError("first_output"));
  const progress = () => {
    if (quiet && !w.struck()) w.set("silence", quiet.pauseMs, () => new CallTimeoutError("pause"));
  };
  // The watch keeps the time: the provider gets its signal instead of a timer of its own.
  const { timeoutMs, ...rest } = req;
  return w.race(
    provider.generateJson({
      ...rest,
      signal: req.signal ? AbortSignal.any([req.signal, w.guard.signal]) : w.guard.signal,
      onProgress: progress,
    }),
  );
}

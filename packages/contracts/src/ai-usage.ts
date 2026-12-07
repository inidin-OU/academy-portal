import { z } from "zod";
import type { AiPurpose } from "./ai-connections";

/*
 * What an organisation's AI used over a period (ADR 0237), and since ADR 0551 how its own chain held up:
 * the models it gave up before another answered, and the total outages, when every model failed.
 */

/** The period of the AI usage per provider and model (ADR 0237): the last days, 30 unless asked. */
export const AiUsageQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(30) });
export type AiUsageQuery = z.infer<typeof AiUsageQuery>;

/**
 * What each provider (one key) served, per model and task, over the period (ADR 0237): calls,
 * tokens for text, seconds of audio heard or spoken live, characters read aloud, the cost from the
 * stored prices, and when it was last used. Counted figures only, no person.
 */
export interface AiUsageRow {
  connectionId: string;
  model: string;
  purpose: AiPurpose | null;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  seconds: number;
  characters: number;
  costEur: number;
  lastAt: string;
  /** Of these calls, how many came after one or more models of the task were given up (ADR 0546, 0551). */
  fellBack: number;
}

/**
 * A model of the organisation's chain given up before another answered (ADR 0546, 0551), counted per
 * task, model and reason over the period: codes only (`http_529`, `call_timeout:pause`, `no_credit` …).
 */
export interface AiFallbackRow {
  purpose: AiPurpose | null;
  connectionId: string;
  vendor: string;
  model: string;
  code: string;
  count: number;
  lastAt: string;
}

/** How a call asked when its chain failed altogether: a streamed answer, a JSON answer, or a speech task. */
export const AI_OUTAGE_KINDS = ["chat", "json", "transcription", "speech", "pronunciation"] as const;
export type AiOutageKind = (typeof AI_OUTAGE_KINDS)[number];

/** One model of a chain that failed altogether, with the code of why (ADR 0546). */
export interface AiOutageLink {
  connectionId: string;
  vendor: string;
  model: string;
  code: string;
}

/**
 * A total outage of the organisation's own chain of a task (ADR 0551): every model failed, so the call
 * had no answer. Per chain and reasons over the period: how often, the first and the last time.
 */
export interface AiOutageRow {
  kind: AiOutageKind;
  purpose: string;
  links: AiOutageLink[];
  count: number;
  firstAt: string;
  lastAt: string;
}

export interface AiUsageView {
  days: number;
  /** 00:00 of the first of the `days` calendar days, today included, in `timeZone` (ADR 0535 addendum Z6). */
  since: string;
  /** The side's zone the days count in: the organisation's, or the platform's. */
  timeZone: string;
  rows: AiUsageRow[];
  /** The organisation's own fallbacks over the same period (ADR 0551). */
  fallbacks: AiFallbackRow[];
  /** The organisation's own total outages over the same period (ADR 0551). */
  outages: AiOutageRow[];
}

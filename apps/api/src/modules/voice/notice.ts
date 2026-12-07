import { createHash } from "node:crypto";
import type { Redis } from "ioredis";
import {
  aiVendorOffers,
  DICTATION_MAX_SECONDS,
  READ_ALOUD_MAX_CHARS,
  REALTIME_MAX_SECONDS,
  VOICE_VENDOR_NAMES,
  type AiVendor,
  type LiveBlock,
  type MyVoiceNoticeView,
  type VoiceNoticeVendor,
  type VoiceNoticeVendorView,
} from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import type { AiRouter } from "../../ai/resolver.js";
import type { Sql } from "../../db/client.js";
import { loadProviders } from "../../operator/providers.js";
import { policyFor } from "../../policy/learner.js";
import { liveApproved, liveBlock } from "../../policy/live-providers.js";
import { relayAvailable } from "../../relay/sessions.js";
import { listenerOf } from "./listener.js";
import { voiceMinutes } from "./minutes.js";

/** Two minutes of 16 kHz mono WAV (what the web app sends) fit well below this. */
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
/** Shorter than this is no speech (and no format a provider takes). */
export const MIN_AUDIO_BYTES = 1000;
/** Dictations a person may send in a minute. */
export const DICTATIONS_PER_MINUTE = 30;

/**
 * The notice's own revision: raise it when the words of the notice before the microphone change in a
 * way the person has to read again (the web app's `voice.notice.*` texts, the app's own notice).
 * Every vendor's notice version changes with it.
 */
export const VOICE_NOTICE_REVISION = 1;

interface Deps {
  sql: Sql;
  redis: Redis;
  router: AiRouter;
}

/** Whose AI hears the person, and what is set up for them (the facts of GET /v1/me/dictation). */
export interface SpeechSetup {
  allowed: boolean;
  whose: "organisation" | "platform";
  platform: boolean;
  listens: boolean;
  realtime: boolean;
  agent: boolean;
  agentBlocked: LiveBlock | null;
  /** Who may hear me (ADR 0292): every provider of a speech task I can use, the ones standing in included. */
  vendors: AiVendor[];
}

/** The speech set up for a person: one answer for dictation and for the notice before the microphone. */
export async function speechSetup(deps: Deps, user: Claims, acceptLanguage?: string | string[]): Promise<SpeechSetup> {
  const { sql, router } = deps;
  const who = await listenerOf(sql, user, acceptLanguage);
  const whose = who.platform ? "platform" : "organisation";
  const none = { listens: false, realtime: false, agent: false, agentBlocked: null, vendors: [] };
  if (!who.allowed) return { allowed: false, whose, platform: who.platform, ...none };
  const scope = who.platform ? null : user.tid;
  const listens = (await router.transcriber(scope, "transcription.dictation")) !== null;
  // Real-time recognition (Mistral) and speech-to-speech (OpenAI) only where a provider was given them,
  // only once whose provider it is approved it for live use (ADR 0311), and only while a relay node
  // of ours can carry them: the browser never connects to the provider itself (ADR 0334).
  const relayed = await relayAvailable(sql);
  const realtime =
    relayed &&
    (await router.audioLinks(scope, "transcription.realtime")).some((l) => l.vendor === "mistral") &&
    (await liveApproved(sql, scope, "mistral", "live_transcription"));
  // Speech-to-speech isn't open to minors (ADR 0217): their protections need the chain.
  const agentLinks = (await router.audioLinks(scope, "voice.agent")).filter((l) => aiVendorOffers(l.vendor, "voice"));
  const agentSetUp = (await policyFor(sql, user)).allows.realtime && agentLinks.length > 0;
  const agentBlocked = agentSetUp ? await liveBlock(sql, user, scope, "openai", "live_conversation") : null;
  const agent = agentSetUp && !agentBlocked && relayed;
  const heard = new Set<AiVendor>();
  for (const purpose of ["transcription.dictation", "transcription.dialog", "pronunciation.assess"] as const)
    for (const l of await router.audioLinks(scope, purpose)) heard.add(l.vendor);
  if (realtime) heard.add("mistral");
  if (agent) for (const l of agentLinks) heard.add(l.vendor);
  return {
    allowed: true,
    whose,
    platform: who.platform,
    listens,
    realtime,
    agent,
    agentBlocked,
    vendors: [...heard].sort(),
  };
}

type Facts = Omit<VoiceNoticeVendorView, "noticeVersion" | "seen" | "current">;

/**
 * What the notice says about each vendor (ADR 0435). On the platform's AI the provider register
 * describes them (ADR 0359): the same row the privacy policy lists, matched by the brand name the
 * notice shows. On an organisation's own AI the organisation is responsible and its privacy notice
 * says where the data goes (ADR 0312): the portal names the vendor and nothing more.
 */
export async function vendorFacts(
  sql: Sql,
  whose: "organisation" | "platform",
  vendors: readonly VoiceNoticeVendor[],
): Promise<Facts[]> {
  const rows = whose === "platform" ? await loadProviders(sql) : [];
  return vendors.map((key) => {
    const name = key === "compatible" ? null : VOICE_VENDOR_NAMES[key];
    const row = name
      ? rows.find((r) => r.name === name && ["ai_language", "speech", "avatar"].includes(r.area))
      : undefined;
    return {
      key,
      name,
      country: row?.country ?? null,
      transfer: (row?.transfer as Facts["transfer"]) ?? null,
      retentionDays: row ? row.retentionDays : null,
      noTraining: row ? row.noTraining : null,
      privacyUrl: row?.privacyUrl ?? null,
    };
  });
}

/** A vendor's notice version: it changes whenever what the notice says about it changes. */
export function noticeVersion(whose: string, facts: Facts): string {
  const body = JSON.stringify([
    VOICE_NOTICE_REVISION,
    whose,
    facts.key,
    facts.name,
    facts.country,
    facts.transfer,
    facts.retentionDays,
    facts.noTraining,
    facts.privacyUrl,
  ]);
  return createHash("sha256").update(body).digest("hex").slice(0, 16);
}

/** The current notice version of each vendor a person can be heard by. */
export async function currentNoticeVersions(
  deps: Deps,
  user: Claims,
  vendors: readonly VoiceNoticeVendor[],
  acceptLanguage?: string | string[],
): Promise<Partial<Record<VoiceNoticeVendor, string>>> {
  const { whose } = await speechSetup(deps, user, acceptLanguage);
  const facts = await vendorFacts(deps.sql, whose, vendors);
  return Object.fromEntries(facts.map((f) => [f.key, noticeVersion(whose, f)]));
}

/** The notice before the microphone for the learning app (GET /v1/me/voice-notice). */
export async function voiceNoticeView(
  deps: Deps,
  user: Claims,
  seen: { at: Partial<Record<string, string>>; versions: Partial<Record<string, string>> },
  acceptLanguage?: string | string[],
): Promise<MyVoiceNoticeView> {
  const setup = await speechSetup(deps, user, acceptLanguage);
  const facts = await vendorFacts(deps.sql, setup.whose, setup.vendors);
  const vendors = facts.map((f): VoiceNoticeVendorView => {
    const version = noticeVersion(setup.whose, f);
    const at = seen.at[f.key];
    const was = seen.versions[f.key] ?? null;
    return { ...f, noticeVersion: version, seen: at ? { at, version: was } : null, current: !!at && was === version };
  });
  const all = createHash("sha256")
    .update(vendors.map((v) => v.noticeVersion).join(","))
    .digest("hex")
    .slice(0, 16);
  const minutes = await voiceMinutes(deps.sql, deps.redis, user, setup.platform);
  return {
    available: setup.allowed && setup.listens,
    whose: setup.whose,
    noticeVersion: all,
    vendors,
    limits: {
      dictationMinBytes: MIN_AUDIO_BYTES,
      dictationMaxBytes: MAX_AUDIO_BYTES,
      dictationMaxSeconds: DICTATION_MAX_SECONDS,
      dictationsPerMinute: DICTATIONS_PER_MINUTE,
      realtimeMaxSeconds: REALTIME_MAX_SECONDS,
      readAloudMaxChars: READ_ALOUD_MAX_CHARS,
      minutes: { limit: minutes.limit, used: minutes.used },
    },
  };
}

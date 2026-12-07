/** Shared contracts for AI provider configuration and the model and voice sessions it enables. */
import { z } from "zod";
import type { LiveBlock } from "./live-providers";
import { llmVendors } from "./ai-video";
import type { Locale } from "./languages";

/**
 * AI connections (ADR 0109, roles in ADR 0110): the platform and every organisation add as many AI
 * providers as they like. Each provider (a connection) has a name, its key and one model per role:
 * reasoning, standard, fast, embeddings, speech recognition and speech output (ADR 0114). Each task is given providers in order; it takes the
 * model of the role it needs from the first one, and the next steps in when it fails. Whose
 * account, whose AI: an organisation's own accounts use its providers, platform accounts (free
 * learners, Pro) the platform's.
 */
export const aiModelKinds = ["chat", "embeddings", "transcription", "speech", "pronunciation", "voice"] as const;
export const AiModelKind = z.enum(aiModelKinds);
export type AiModelKind = z.infer<typeof AiModelKind>;

/**
 * What a provider's model is for: `reasoning` for planning and checks, `standard` for answers and
 * most texts, `fast` for bulk work, `embeddings` for the vectors of knowledge search,
 * `transcription` to turn speech into text (captions, video transcripts), `speech` to read text
 * aloud in a voice, `pronunciation` to assess how something was pronounced and `voice` for a
 * speech-to-speech conversation (ADR 0202).
 */
export const aiModelRoles = [
  "reasoning",
  "standard",
  "fast",
  "embeddings",
  "transcription",
  "speech",
  "pronunciation",
  "voice",
] as const;
export const AiModelRole = z.enum(aiModelRoles);
export type AiModelRole = z.infer<typeof AiModelRole>;
export type AiChatRole = "reasoning" | "standard" | "fast";

export const aiRoleKind = (role: AiModelRole): AiModelKind =>
  role === "reasoning" || role === "standard" || role === "fast" ? "chat" : role;

/**
 * Who provides AI to the platform and organisations: the language model vendors, Azure AI Speech
 * for speech only (recognition, output and pronunciation assessment, ADR 0202), and ElevenLabs for
 * speech recognition and speech output, one or several voices (ADR 0436).
 */
export const speechOnlyVendors = ["azure", "elevenlabs"] as const;
export type SpeechOnlyVendor = (typeof speechOnlyVendors)[number];
export const aiVendors = [...llmVendors, ...speechOnlyVendors] as const;
export const AiVendor = z.enum(aiVendors);
export type AiVendor = z.infer<typeof AiVendor>;

/** A vendor of speech only, without language models: Azure AI Speech and ElevenLabs. */
export const speechOnly = (vendor: AiVendor): vendor is SpeechOnlyVendor =>
  (speechOnlyVendors as readonly string[]).includes(vendor);

/**
 * Who offers what besides language models: embeddings and speech come from OpenAI, Mistral and own
 * OpenAI-compatible servers; Azure offers speech and pronunciation assessment and nothing else,
 * ElevenLabs speech recognition and output; a speech-to-speech conversation comes from OpenAI (Realtime).
 */
export const aiVendorOffers = (vendor: AiVendor, kind: AiModelKind): boolean => {
  if (vendor === "azure") return kind === "transcription" || kind === "speech" || kind === "pronunciation";
  if (vendor === "elevenlabs") return kind === "transcription" || kind === "speech";
  if (kind === "pronunciation") return false;
  if (kind === "voice") return vendor === "openai";
  return kind === "chat" || vendor === "openai" || vendor === "mistral" || vendor === "compatible";
};

/**
 * The text roles a provider without the wanted one answers with, in order: a task that wants a
 * reasoning model takes the standard one where there is none, and so on.
 */
export const AI_ROLE_STANDINS: Record<AiChatRole, AiChatRole[]> = {
  reasoning: ["reasoning", "standard", "fast"],
  standard: ["standard", "reasoning", "fast"],
  fast: ["fast", "standard", "reasoning"],
};

/**
 * The tasks. `chat.default` serves every text task that has no providers of its own. `embeddings`
 * makes the vectors for knowledge search; it never falls back to another provider, as vectors only
 * compare with vectors of the same model. Live captions without providers of their own take the
 * video transcripts', and so does dictation; the companion's voice the narration's, and the other
 * assistants' voice the companion's (so on to the narration's, when the companion has none of its own). Narration keeps to its first provider,
 * so a course's voice doesn't change halfway. The `chat.studio.*` tasks and narration take effect
 * with the course studio.
 */
export const aiPurposes = [
  "chat.default",
  "chat.companion",
  "chat.memory",
  "chat.practice",
  "chat.flashcards",
  "chat.translate",
  "chat.safety",
  "chat.knowledge",
  "chat.knowledge_answer",
  "chat.course",
  "chat.assist",
  "chat.canvas",
  "chat.studio.plan",
  "chat.studio.draft",
  "chat.studio.check",
  "chat.studio.second_check",
  "chat.studio.third_check",
  "chat.studio.blocks",
  "chat.studio.block_check",
  "embeddings",
  "transcription.media",
  "transcription.live",
  "transcription.dictation",
  "transcription.dialog",
  "transcription.realtime",
  "speech.narration",
  "speech.companion",
  "speech.assistant",
  "speech.lesson",
  "pronunciation.assess",
  "voice.agent",
  "lab.workplace",
] as const;
export const AiPurpose = z.enum(aiPurposes);
export type AiPurpose = z.infer<typeof AiPurpose>;

/** The text tasks; every one falls back to `chat.default`. */
export type AiChatPurpose = Extract<AiPurpose, `chat.${string}` | "lab.workplace">;
export type AiTranscriptionPurpose = Extract<AiPurpose, `transcription.${string}`>;
export type AiSpeechPurpose = Extract<AiPurpose, `speech.${string}`>;
export type AiPronunciationPurpose = Extract<AiPurpose, `pronunciation.${string}`>;

/** The kind of model each task needs. */
export const AI_PURPOSE_ROLE: Record<AiPurpose, AiModelRole> = {
  "chat.default": "standard",
  "chat.companion": "standard",
  "chat.memory": "fast",
  "chat.practice": "standard",
  "chat.flashcards": "fast",
  "chat.translate": "fast",
  "chat.safety": "fast",
  "chat.knowledge": "standard",
  "chat.knowledge_answer": "standard",
  "chat.course": "reasoning",
  "chat.assist": "standard",
  "chat.canvas": "standard",
  "chat.studio.plan": "reasoning",
  "chat.studio.draft": "fast",
  "chat.studio.check": "reasoning",
  "chat.studio.second_check": "reasoning",
  "chat.studio.third_check": "reasoning",
  // The block factory (ADR 0181) picks its models itself; providers given here go first.
  "chat.studio.blocks": "standard",
  "chat.studio.block_check": "reasoning",
  embeddings: "embeddings",
  "transcription.media": "transcription",
  "transcription.live": "transcription",
  "transcription.dictation": "transcription",
  "transcription.dialog": "transcription",
  "transcription.realtime": "transcription",
  "speech.narration": "speech",
  "speech.companion": "speech",
  "speech.assistant": "speech",
  "speech.lesson": "speech",
  "pronunciation.assess": "pronunciation",
  "voice.agent": "voice",
  "lab.workplace": "standard",
};

/** Whose providers a task without its own takes; tasks left out take only their own. */
export const AI_PURPOSE_DEFAULT: Partial<Record<AiPurpose, AiPurpose>> = {
  ...Object.fromEntries(
    aiPurposes.filter((p) => /^(chat|lab)\./.test(p) && p !== "chat.default").map((p) => [p, "chat.default"]),
  ),
  // Answers from the organisation's knowledge (ADR 0509) take the companion's providers while they have none.
  "chat.knowledge_answer": "chat.companion",
  "transcription.live": "transcription.media",
  "transcription.dictation": "transcription.media",
  "transcription.dialog": "transcription.dictation",
  "speech.companion": "speech.narration",
  "speech.assistant": "speech.companion",
  "speech.lesson": "speech.narration",
};

/**
 * Whose providers a task serves with: its own, else its default's, and so on up the defaults.
 * Null when none along the way has any.
 */
export function aiPurposeSource(purpose: AiPurpose, has: (p: AiPurpose) => boolean): AiPurpose | null {
  for (let p: AiPurpose | undefined = purpose; p; p = AI_PURPOSE_DEFAULT[p]) if (has(p)) return p;
  return null;
}

/** Tasks that only ever use their first provider: vectors, and a course's voice, must stay the same. */
export const AI_SINGLE_PROVIDER: readonly AiPurpose[] = ["embeddings", "speech.narration"];

export const aiPurposeKind = (purpose: AiPurpose): AiModelKind => aiRoleKind(AI_PURPOSE_ROLE[purpose]);

/** Providers in a task's order: the first serves, the others step in when it fails. */
export const MAX_ROUTE_MODELS = 5;

/**
 * How hard a language model thinks (ADR 0416): more costs more tokens and time and gives better
 * answers. Anthropic takes it as its effort, OpenAI's reasoning models as their reasoning effort
 * (xhigh and max as high); the other providers ignore it.
 */
export const AI_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export const AiEffort = z.enum(AI_EFFORTS);
export type AiEffort = z.infer<typeof AiEffort>;

/** Vendors whose models take an effort (ADR 0416); the others ignore it. */
export const AI_EFFORT_VENDORS: readonly AiVendor[] = ["anthropic", "openai"];

export interface AiModelView {
  id: string;
  connectionId: string;
  role: AiModelRole;
  kind: AiModelKind;
  model: string;
  /**
   * For the cost records, null when unknown: euros per million tokens (in and out) for language
   * and embeddings models, per minute of audio for speech recognition, per million characters for
   * speech output (input only).
   */
  inputPrice: number | null;
  outputPrice: number | null;
  /** Speech output: the voice it reads with. */
  voice: string | null;
  /** Language models: how hard it thinks; null: the platform default (ADR 0416). */
  effort: AiEffort | null;
  /**
   * Language models: euros per million input tokens read from the provider's cache, and written to
   * it (ADR 0418); null: the provider's usual share of the input price. Not the input price itself.
   */
  cacheReadPrice: number | null;
  cacheWritePrice: number | null;
}

export interface AiConnectionView {
  id: string;
  name: string;
  vendor: AiVendor;
  /** Start and end of the key, to recognise it; the key itself never leaves the server. */
  keyHint: string | null;
  /** An own OpenAI-compatible server's address (also another address for a vendor's embeddings). */
  endpoint: string | null;
  /** Euros a month; past it, the provider is skipped like a broken one while another can answer. */
  monthlyBudget: number | null;
  /** This month's cost from the stored prices (models without prices count nothing). */
  spentThisMonth: number;
  checkedAt: string | null;
  /** The last check's failure, or null when it answered. */
  checkError: string | null;
  updatedAt: string;
  /** Its models by role; a role it has no model for is missing. */
  models: Partial<Record<AiModelRole, AiModelView>>;
}

export interface AiSetupView {
  /** The platform only: its AI is switched on (the companion of free learners and Pro, the studio). */
  enabled: boolean;
  connections: AiConnectionView[];
  /** Provider (connection) ids per task, in order. Tasks without providers of their own are left out. */
  routes: Partial<Record<AiPurpose, string[]>>;
  /** A task's own effort, above its models' (ADR 0416). Tasks without one are left out. */
  efforts: Partial<Record<AiPurpose, AiEffort>>;
  /** The effort where neither the task nor the model sets one (the server's AI_EFFORT). */
  defaultEffort?: AiEffort;
  /** An organisation whose knowledge is in the protection mode (ADR 0482, 0513). */
  knowledgeProtection?: boolean;
}

/** In the protection mode, knowledge answers take only providers of their own: nothing is taken over (ADR 0513). */
export const aiOwnOnly = (setup: Pick<AiSetupView, "knowledgeProtection">, purpose: AiPurpose): boolean =>
  purpose === "chat.knowledge_answer" && setup.knowledgeProtection === true;

/** What OpenAI is sent for an effort: it knows no level above high (ADR 0416). */
export const aiSentEffort = (vendor: AiVendor, level: AiEffort): AiEffort =>
  vendor === "openai" && (level === "xhigh" || level === "max") ? "high" : level;

/**
 * A task's effort as the server takes it (ADR 0416): the task's own, else its model's, else the
 * default; null where the provider ignores it (or the model isn't a language model).
 */
export function aiEffortFor(
  vendor: AiVendor,
  model: Pick<AiModelView, "kind" | "effort">,
  own: AiEffort | undefined,
  fallback: AiEffort,
): { level: AiEffort; from: "task" | "model" | "default"; sent: AiEffort } | null {
  if (model.kind !== "chat" || !AI_EFFORT_VENDORS.includes(vendor)) return null;
  const level = own ?? model.effort ?? fallback;
  return { level, from: own ? "task" : model.effort ? "model" : "default", sent: aiSentEffort(vendor, level) };
}

/** The course factory's tasks that, without providers of their own, pick the cheapest model of their kind (ADR 0181). */
export const AI_FACTORY_PURPOSES: readonly AiPurpose[] = ["chat.studio.blocks", "chat.studio.block_check"];

/** The model a provider would use for a task: the one of its role, or for text a stand-in role's. */
export function aiModelFor(c: AiConnectionView, purpose: AiPurpose): { model: AiModelView; standIn: boolean } | null {
  const role = AI_PURPOSE_ROLE[purpose];
  // Text takes a stand-in role's model where it has none of its own; the other roles only their own.
  const roles = aiRoleKind(role) === "chat" ? AI_ROLE_STANDINS[role as AiChatRole] : [role];
  for (const r of roles) {
    const m = c.models[r];
    if (m) return { model: m, standIn: r !== role };
  }
  return null;
}

const name = z.string().trim().min(1).max(80);
const apiKey = z.string().trim().min(8).max(500);
const price = z.number().min(0).max(100_000);
const modelName = z.string().trim().min(1).max(200);
const voiceName = z.string().trim().min(1).max(200);

/** A model per role; null removes the role's model (when editing). */
export const AiRoleModels = z.partialRecord(AiModelRole, modelName.nullable());
export type AiRoleModels = z.infer<typeof AiRoleModels>;

/**
 * Prices per role, euros per million tokens (input, output). Language models may add their prices
 * for cached input (ADR 0418): reading the cache, and writing it; left out, they stay as stored.
 */
export const AiRolePrices = z.partialRecord(
  AiModelRole,
  z.object({
    input: price.nullable(),
    output: price.nullable(),
    cacheRead: price.nullable().optional(),
    cacheWrite: price.nullable().optional(),
  }),
);
export type AiRolePrices = z.infer<typeof AiRolePrices>;

/** Whether a role's prices bring cache prices along (left out: the stored ones stay). */
export const aiCachePriced = (p: { cacheRead?: number | null; cacheWrite?: number | null }) =>
  p.cacheRead !== undefined || p.cacheWrite !== undefined;

/** How hard each language model thinks (ADR 0416); null: the default. */
export const AiRoleEfforts = z.partialRecord(z.enum(["reasoning", "standard", "fast"]), AiEffort.nullable());
export type AiRoleEfforts = z.infer<typeof AiRoleEfforts>;

/**
 * A provider with its models, in one step: every chosen model is checked with one tiny request
 * before anything is stored. At least one model. A speech output model needs its voice.
 */
export const CreateAiConnectionRequest = z.object({
  name: name.optional(),
  vendor: AiVendor,
  apiKey: apiKey.optional(),
  endpoint: z.url().max(500).optional(),
  monthlyBudget: price.nullable().optional(),
  models: AiRoleModels,
  prices: AiRolePrices.optional(),
  efforts: AiRoleEfforts.optional(),
  voice: voiceName.optional(),
});
export type CreateAiConnectionRequest = z.infer<typeof CreateAiConnectionRequest>;

/** A new key replaces the stored one; without it the stored key stays. Models given replace the role's (null removes it). */
export const UpdateAiConnectionRequest = CreateAiConnectionRequest.omit({ vendor: true }).extend({
  endpoint: z.url().max(500).nullable().optional(),
  models: AiRoleModels.optional(),
});
export type UpdateAiConnectionRequest = z.infer<typeof UpdateAiConnectionRequest>;

/**
 * The models a key may use, to pick from before a provider is added (or for an existing one with
 * its stored key, by `connectionId`).
 */
export const ListAiProviderModelsRequest = z.object({
  kind: AiModelKind.default("chat"),
  vendor: AiVendor.optional(),
  apiKey: apiKey.optional(),
  endpoint: z.url().max(500).optional(),
  connectionId: z.uuid().optional(),
});
export type ListAiProviderModelsRequest = z.infer<typeof ListAiProviderModelsRequest>;

/**
 * The providers of every task, in order (all of them: a task left out has none of its own). The
 * default needs one as soon as any text task has some. `enabled` is the platform's switch and
 * ignored for organisations.
 */
export const SaveAiRoutingRequest = z.object({
  enabled: z.boolean().optional(),
  routes: z.partialRecord(AiPurpose, z.array(z.uuid()).max(MAX_ROUTE_MODELS)),
  /** Text tasks' own effort, all of them (one left out or null takes its models'); left out: unchanged (ADR 0416). */
  efforts: z.partialRecord(AiPurpose, AiEffort.nullable()).optional(),
});
export type SaveAiRoutingRequest = z.infer<typeof SaveAiRoutingRequest>;

/** The voices a speech output model may read with, to pick from (for a new provider, or by `connectionId` with its stored key). */
export const ListAiVoicesRequest = z.object({
  vendor: AiVendor.optional(),
  apiKey: apiKey.optional(),
  endpoint: z.url().max(500).optional(),
  connectionId: z.uuid().optional(),
});
export type ListAiVoicesRequest = z.infer<typeof ListAiVoicesRequest>;

/**
 * A voice to choose: a speaker. Mistral's older voices (Voxtral 2) come in one variant per mood
 * (`en_paul_neutral`, `en_paul_happy` …): they are one speaker (`en_paul`) with those `moods`.
 * Its newer ones (Voxtral 3, and voices of one's own) are one id each and take any mood as a mark
 * in the text (`tags`). Other vendors' voices have neither: their tone comes on its own.
 */
export interface AiVoiceOption {
  id: string;
  label?: string;
  /** Two-letter codes (en, de, fr …), where the vendor says. */
  languages?: string[];
  /** The moods it has variants for. */
  moods?: string[];
  /** It takes the mood as a mark in the text, e.g. `[emotion=warm]`. */
  tags?: boolean;
  /** A saved (cloned) voice of the account, not one of the provider's (Mistral): it needs the person's consent (ADR 0315). */
  own?: boolean;
  /** For an own voice in an organisation: the consent register's word (`given` may be used; `missing` and `revoked` are blocked). */
  consent?: "given" | "revoked" | "missing" | null;
}

/** `listed: false`: the server has no list of voices; the voice is typed in. */
export interface ListAiVoicesResponse {
  voices: AiVoiceOption[];
  listed: boolean;
}

/**
 * The mood each speech task reads in, the first a voice can do (no analysis of the person: a
 * fixed tone per task). `neutral` needs no mark.
 */
export const AI_SPEECH_MOODS: Record<AiSpeechPurpose, string[]> = {
  "speech.narration": ["confident", "calm", "neutral"],
  "speech.companion": ["warm", "cheerful", "happy", "neutral"],
  "speech.assistant": ["calm", "neutral"],
  "speech.lesson": ["calm", "neutral"],
};

/** Mistral's voice when a provider names none: English, neutral. */
export const MISTRAL_DEFAULT_VOICE = "en_paul";

/**
 * Whether a Mistral speech model reads the newer voices (Voxtral 3: `voice_481` and the like, and
 * voices of one's own, which take the mood as a mark): Voxtral TTS 3 (`voxtral-mini-tts-3-0`) does,
 * the older models (`voxtral-mini-tts-2603`) read only the older voices, one per speaker and mood
 * ("voice is not supported for speech v1"). Null: the name doesn't say (`…-latest`).
 */
export function mistralReadsNewerVoices(model: string): boolean | null {
  const m = model.toLowerCase();
  if (/tts-3|tts-v3|-3-\d|-3$/.test(m)) return true;
  if (/latest/.test(m)) return null;
  return false;
}

/** The voices a provider's speech model can read with: for Mistral's older models only the older voices. */
export function voicesForModel<V extends { moods?: string[] }>(
  vendor: AiVendor,
  model: string | null,
  voices: V[],
): V[] {
  if (vendor !== "mistral" || !model || mistralReadsNewerVoices(model) !== false) return voices;
  return voices.filter((v) => v.moods?.length);
}

/** A text read aloud in the task's voice: the companion's answers, and the other assistants' (ADR 0197). */
export const ReadAloudRequest = z.object({
  text: z.string().trim().min(1).max(4000),
  /** The text's language when it isn't the listener's (a language course, ADR 0204). */
  language: z
    .string()
    .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
    .optional(),
});
export type ReadAloudRequest = z.infer<typeof ReadAloudRequest>;

/**
 * My own voice for what is read aloud to me (the companion), among the voices of the provider
 * that reads to me, in my language. Without a choice, a voice in my language is taken (else the
 * provider's).
 */
export interface MyVoiceView {
  /** A voice reads to me at all. */
  available: boolean;
  /** Whose AI reads to me: my organisation's, or the platform's (free learners, platform accounts). */
  whose: "organisation" | "platform";
  /** Why none reads: my organisation offers me no AI, or whose AI it is has no speech output set up. */
  reason: "ai_not_offered" | "no_voice" | null;
  vendor: AiVendor | null;
  /** The language the assistants speak with me (ADR 0238): my portal language when a provider here reads it, else English. */
  language: string;
  /** My portal language. */
  wanted: string;
  /** No provider here reads my language, so the assistants speak English with me. */
  fallback: boolean;
  voices: AiVoiceOption[];
  /** Whether the vendor lists voices; else one is typed in. */
  listed: boolean;
  /** What I chose, null: the automatic one. */
  chosen: string | null;
  /** The voice that reads to me now. */
  current: string | null;
  /** Mistral: the tone follows the task (moods). Others: their tone comes on its own. */
  moods: boolean;
  /** The provider's speech model reads only Mistral's older voices (none of them German): a newer model reads them all. */
  limited: boolean;
}

/**
 * Which of the portal's languages the assistants can speak on a side's AI (ADR 0238): per language
 * whether one of the providers reading the companion's answers reads it, and which. Without any
 * speech output the assistants write in every language.
 */
export interface SpeechLanguagesView {
  speech: boolean;
  languages: { code: Locale; reads: boolean; vendors: AiVendor[] }[];
}

export const SaveMyVoiceRequest = z.object({ voice: voiceName.nullable() });
export type SaveMyVoiceRequest = z.infer<typeof SaveMyVoiceRequest>;

/** A sample sentence in my language, read with this voice (not yet saved), else with mine. */
export const SampleMyVoiceRequest = z.object({ voice: voiceName.optional() });
export type SampleMyVoiceRequest = z.infer<typeof SampleMyVoiceRequest>;

/**
 * Whether I can speak into the AI's input fields (ADR 0193): the speech recognition of whose AI
 * serves me (my organisation's, or the platform's for its own learners and platform accounts).
 */
export interface MyDictationView {
  available: boolean;
  whose: "organisation" | "platform";
  /** Why not: my organisation offers me no AI, or whose AI it is has no speech recognition. */
  reason: "ai_not_offered" | "no_speech_recognition" | null;
  /** Send right after dictating (my choice, kept with me, ADR 0202). */
  autoSend: boolean;
  /** Conversation mode (ADR 0202): minutes a day I may speak with the AI (null: no limit), and used today. */
  minutes: { limit: number | null; used: number };
  /** Real-time recognition is set up (text appears while I speak). */
  realtime: boolean;
  /** Speech-to-speech is set up (the AI hears and speaks itself, without reading my course material). */
  agent: boolean;
  /** Speech-to-speech is set up but its provider isn't approved for live use yet (ADR 0311): closed, and why. */
  agentBlocked: LiveBlock | null;
  /**
   * Who hears me (ADR 0292): the vendors of my speech tasks (dictation, conversation, real-time
   * recognition, speech-to-speech, pronunciation), for the notice before I speak the first time.
   */
  vendors: AiVendor[];
}

/**
 * Who turns speech into text for a task of the session's organisation (ADR 0318): its own
 * providers, else the platform's (ADR 0114). `compatible` is an own speech server, also the
 * server's configured one.
 */
export interface SpeechRecognitionBy {
  whose: "organisation" | "platform";
  vendors: AiVendor[];
}

/** For the notices of live captions and of the Studio's transcripts; null where nothing recognises speech. */
export interface MySpeechRecognitionView {
  /** Transcripts of recordings and videos (Studio, course videos). */
  media: SpeechRecognitionBy | null;
  /** Live captions. */
  live: SpeechRecognitionBy | null;
}

/**
 * A short-lived session for real-time recognition or speech-to-speech (ADR 0202), through one of
 * our relay nodes (ADR 0334): the browser connects only there, never to the provider, and never
 * gets the provider's secret.
 */
export interface RealtimeSessionView {
  /** The relay node's WebSocket address. */
  url: string;
  /** Sent as the first message (`{ "type": "ticket", "ticket": … }`); works once, until `connectBy`. */
  ticket: string;
  connectBy: string;
  /** When the session ends (the browser starts the next one then). */
  expiresAt: string;
  /** The audio the browser sends: PCM16 mono at this rate (24 kHz for speech-to-speech, 16 kHz for recognition). */
  sampleRate: number;
  model: string;
  language: string;
  /**
   * Speech-to-speech: the sentence the AI opens a spoken conversation with ("I am an AI …", ADR
   * 0321), in the person's language; null in a follow-on session. The browser has the model speak first.
   */
  notice?: string | null;
  /** Speech-to-speech language practice: binds saved turns to the partner the server opened. */
  practiceRelayId?: string;
}

/** What a real-time session used, reported when it ends (minutes, and the cost record). */
export const VoiceUsageRequest = z.object({
  kind: z.enum(["realtime", "agent"]),
  seconds: z.number().min(0).max(7200),
  /** The model the session was made with (`RealtimeSessionView.model`): recorded against it, not the task's first provider (ADR 0237). */
  model: z.string().trim().min(1).max(200).optional(),
});
export type VoiceUsageRequest = z.infer<typeof VoiceUsageRequest>;

/** One exchange of a speech-to-speech conversation, kept as text in the person's conversation. */
export const VoiceAgentTurnRequest = z.object({
  practiceRelayId: z.uuid().optional(),
  said: z.string().trim().min(1).max(4000),
  answered: z.string().trim().min(1).max(8000),
});
export type VoiceAgentTurnRequest = z.infer<typeof VoiceAgentTurnRequest>;

export const SaveDictationSettings = z.object({ autoSend: z.boolean() });
export type SaveDictationSettings = z.infer<typeof SaveDictationSettings>;

/** What I said, as text (empty when nothing was understood). */
export interface DictationResponse {
  text: string;
  /** The recognition handed it back in this language; `text` is it translated into my portal language (ADR 0208). */
  heardIn?: string;
}

/** The language a dictation is in, when the person names it (else their profile's). */
export const DictationQuery = z.object({
  language: z
    .string()
    .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
    .optional(),
  /** `dialog`: said in the conversation mode, which counts its minutes (ADR 0202). */
  purpose: z.enum(["dictation", "dialog"]).optional(),
});
export type DictationQuery = z.infer<typeof DictationQuery>;

/** Whether what the AI writes can be read aloud to me, with whose voice (ADR 0197). */
export interface MyReadAloudView {
  available: boolean;
  whose: "organisation" | "platform";
  /** Why not: my organisation offers me no AI, or whose AI it is has no speech output. */
  reason: "ai_not_offered" | "no_voice" | null;
}

/**
 * How a sentence was pronounced against its text (ADR 0202), as feedback for practice, never a
 * grade: scores 0–100, each word with its accuracy and kind of error, and its sounds where the
 * assessment gives them. `detail: "heard"`: no pronunciation assessment is set up, so only whether
 * the words were recognised.
 */
export interface PronunciationResult {
  heard: string;
  understood: boolean;
  scores: {
    overall: number | null;
    accuracy: number | null;
    fluency: number | null;
    completeness: number | null;
    prosody: number | null;
  };
  words: {
    word: string;
    accuracy: number | null;
    error: "none" | "omission" | "insertion" | "mispronunciation";
    sounds: { sound: string; accuracy: number | null }[];
  }[];
  detail: "azure" | "heard";
}

/** What was to be said, and in which language (`en-GB` or `en`). The audio is the request's body. */
export const AssessPronunciationQuery = z.object({
  text: z.string().trim().min(1).max(500),
  language: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
});
export type AssessPronunciationQuery = z.infer<typeof AssessPronunciationQuery>;

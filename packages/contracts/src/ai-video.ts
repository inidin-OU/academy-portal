// AI video providers and the organisation's own integrations (keys, models, webhooks): what the API and the web app share.
import { z } from "zod";
import type { LiveAvatarSessionView, LiveBlock } from "./live-providers";
import type { LikenessStatus } from "./likeness";

/**
 * AI video providers. Each organisation connects its own accounts (Admin → Integrations); jobs hand
 * work to a provider, wait for it and import the finished video into the media library, where it is
 * streamed from our servers and marked as AI-generated. LiveAvatar powers the live course tutor.
 */
export const integrationProviders = [
  "heygen",
  "synthesia",
  "liveavatar",
  "deepl",
  "bfl",
  "openai",
  "gemini_image",
  "firefly",
  "pexels",
  "pixabay",
  "speech",
  "embeddings",
  "llm",
] as const;
export const IntegrationProvider = z.enum(integrationProviders);
export type IntegrationProvider = z.infer<typeof IntegrationProvider>;

/**
 * Who serves a language model: an organisation's (provider `llm`), which every AI feature but the
 * companion uses, or the platform's for the AI learning companion (ADR 0018). `compatible` is an
 * own OpenAI-compatible server (Azure OpenAI, vLLM, Ollama, a gateway, …).
 */
export const llmVendors = ["anthropic", "openai", "mistral", "gemini", "compatible"] as const;
export const LlmVendor = z.enum(llmVendors);
export type LlmVendor = z.infer<typeof LlmVendor>;

/**
 * Each vendor's model when a save names none (names change over time). The settings cards send the
 * model picked from the vendor's list (ListModelsResponse); this is only the server's fallback. An
 * own server always names its model.
 */
export const llmDefaultModels = {
  anthropic: "claude-opus-5-5",
  openai: "gpt-5",
  mistral: "mistral-large-latest",
  gemini: "gemini-2.5-pro",
} as const satisfies Record<Exclude<LlmVendor, "compatible">, string>;

export const videoProviders = ["heygen", "synthesia"] as const;
export const VideoProvider = z.enum(videoProviders);
export type VideoProvider = z.infer<typeof VideoProvider>;

/**
 * A provider's key. Speech recognition also takes the server's address (an OpenAI-compatible
 * transcription API: OpenAI when left out, or the organisation's own Whisper server, which may need
 * no key) and the model. The language model takes its vendor, the model (each vendor has a default)
 * and, for an own OpenAI-compatible server, the address. Without a key, the stored one is used again
 * for the same vendor and address (to change only the model).
 */
export const SaveIntegrationRequest = z.object({
  apiKey: z.string().trim().min(8).max(500).optional(),
  endpoint: z.url().max(500).optional(),
  model: z.string().trim().min(1).max(100).optional(),
  vendor: LlmVendor.optional(),
  /** Adobe Firefly: the OAuth client's id (the key is its secret). */
  clientId: z.string().trim().min(8).max(200).optional(),
  /** A picture generator without a public price (Adobe Firefly): what one picture costs the organisation, in euros. */
  pictureEur: z.number().min(0).max(10).optional(),
});
export type SaveIntegrationRequest = z.infer<typeof SaveIntegrationRequest>;

/**
 * Asks which models a key may use for one task (language model, embeddings, speech recognition):
 * the save body without the model. Without a key, the stored one is used, as when saving.
 */
export const ListModelsRequest = SaveIntegrationRequest.omit({ model: true, clientId: true, pictureEur: true });
export type ListModelsRequest = z.infer<typeof ListModelsRequest>;

/** One model a provider offers for a task: its id, and its display name and release where the provider gives them. */
export interface ModelOption {
  id: string;
  /** The vendor's display name, where it gives one. */
  label?: string;
  /** When the vendor released it (ISO), where it says. */
  created?: string;
}

/** The models a key may use for a task, as the settings page offers them to choose. */
export interface ListModelsResponse {
  /** Newest first; only models this task can use. */
  models: ModelOption[];
  /** False: the server offers no model list (an own server), so the model's name is typed in. */
  listed: boolean;
}

/** What the settings page shows of an organisation's integration: connected or not, its key's ends, account and model. */
export interface IntegrationView {
  provider: IntegrationProvider;
  connected: boolean;
  /** Start and end of the key, to recognise it; the key itself never leaves the server. */
  keyHint: string | null;
  accountName: string | null;
  /** The provider tells us when work is done; without it, we ask every little while. */
  webhook: boolean;
  /** Speech recognition: the server's address and the model (null for the other providers). */
  endpoint: string | null;
  model: string | null;
  /** The language model's vendor (null for the other providers). */
  vendor: LlmVendor | null;
  /** A picture generator without a public price: what one picture costs the organisation, in euros. */
  pictureEur: number | null;
  updatedAt: string | null;
}

const title = z.string().trim().min(1).max(200);
/** Language of the spoken text, for subtitles and search (en, de, …). */
const language = z.string().min(2).max(8).default("en");
const providerId = z.string().trim().min(1).max(200);
/** A picture of a presentation (`<random>.<ext>` from its picture upload); PNG or JPEG, which every provider takes. */
export const SlidePicture = z.string().regex(/^[A-Za-z0-9_-]{16,}\.(jpg|png)$/);

export const AvatarScene = z.object({
  avatarId: providerId,
  /** Optional: the avatar's own voice otherwise. */
  voiceId: providerId.optional(),
  script: z.string().trim().min(1).max(5000),
  /** Background colour (#rrggbb), or the provider's default. */
  background: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
});
export type AvatarScene = z.infer<typeof AvatarScene>;

export const CreateAvatarJobRequest = z.discriminatedUnion("kind", [
  /** An avatar speaking a script; several scenes make one video. */
  z.object({
    kind: z.literal("video"),
    provider: VideoProvider,
    title,
    language,
    scenes: z.array(AvatarScene).min(1).max(50),
    aspectRatio: z.enum(["16:9", "9:16", "1:1", "4:5"]).default("16:9"),
    resolution: z.enum(["720p", "1080p", "4k"]).default("1080p"),
    /** Burn subtitles into the picture (subtitles are imported either way). */
    burnCaptions: z.boolean().default(false),
    /** Synthesia: free, watermarked test video. */
    test: z.boolean().default(false),
  }),
  /** A provider template, its variables filled in (keyed by variable name, in the provider's format). */
  z.object({
    kind: z.literal("template"),
    provider: VideoProvider,
    title,
    language,
    templateId: providerId,
    variables: z.record(z.string().max(200), z.unknown()),
    test: z.boolean().default(false),
  }),
  /**
   * HeyGen's Video Agent: a video it plans and makes itself from a prompt (a brief: length, audience,
   * style, scenes), optionally with PDF presentations and pictures of slides as material.
   */
  z.object({
    kind: z.literal("agent"),
    provider: z.literal("heygen"),
    title,
    language,
    prompt: z.string().trim().min(1).max(10_000),
    avatarId: providerId.optional(),
    voiceId: providerId.optional(),
    orientation: z.enum(["landscape", "portrait"]).optional(),
    presentationIds: z.array(z.uuid()).max(20).default([]),
    /** A look of HeyGen's Video Agent (its list of styles), instead of describing one in the prompt. */
    styleId: providerId.optional(),
    /** The colours, fonts and logo of one of the account's brand kits. */
    brandKitId: providerId.optional(),
    /** Pictures of a presentation's slides (taken in the browser), handed over as material in this order; with the PDFs at most 20 files. */
    slideImages: z.object({ presentationId: z.uuid(), images: z.array(SlidePicture).min(1).max(20) }).optional(),
  }),
  /**
   * A presentation as a video, slide by slide: each slide's picture (taken in the browser) behind the
   * avatar, saying that slide's text. Synthesia places the avatar small in front of the slide; HeyGen's
   * scenes fill the frame, so there the avatar stands cut out in front of the slide, or only its voice speaks.
   */
  z.object({
    kind: z.literal("slides"),
    provider: VideoProvider,
    title,
    language,
    presentationId: z.uuid(),
    avatarId: providerId,
    /** The avatar's own voice otherwise (HeyGen needs one where only the voice speaks). */
    voiceId: providerId.optional(),
    slides: z
      .array(z.object({ image: SlidePicture, script: z.string().trim().min(1).max(5000) }))
      .min(1)
      .max(50),
    /** Synthesia: how and where the avatar stands on each slide. */
    placement: z
      .object({
        style: z.enum(["circular", "rectangular"]).default("circular"),
        align: z.enum(["left", "center", "right"]).default("right"),
        /** Its size, 1 being Synthesia's usual. */
        scale: z.number().min(0.2).max(1.5).default(0.5),
      })
      .default({ style: "circular", align: "right", scale: 0.5 }),
    /** HeyGen: the avatar on every slide, on the first and last only (the voice on the others), or only its voice. */
    presence: z.enum(["all", "ends", "voice"]).default("ends"),
    resolution: z.enum(["720p", "1080p"]).default("1080p"),
    /** Synthesia: free, watermarked test video. */
    test: z.boolean().default(false),
  }),
  /** HeyGen: a library video translated and re-voiced into other languages (one new video each). */
  z.object({
    kind: z.literal("translation"),
    provider: z.literal("heygen"),
    title,
    videoAssetId: z.uuid(),
    /** HeyGen language names, e.g. "German", "Spanish (Spain)". */
    languages: z.array(z.string().trim().min(2).max(80)).min(1).max(20),
    mode: z.enum(["speed", "precision"]).default("speed"),
  }),
  /** Synthesia: a library video dubbed into other languages (one new video each). */
  z.object({
    kind: z.literal("dubbing"),
    provider: z.literal("synthesia"),
    title,
    videoAssetId: z.uuid(),
    sourceLanguage: z.string().trim().min(2).max(40).optional(),
    languages: z.array(z.string().trim().min(2).max(40)).min(1).max(20),
    lipsync: z.boolean().default(false),
  }),
]);
export type CreateAvatarJobRequest = z.input<typeof CreateAvatarJobRequest>;
export type AvatarJobRequest = z.infer<typeof CreateAvatarJobRequest>;
export type AvatarJobKind = AvatarJobRequest["kind"];

export const avatarJobStatuses = ["queued", "running", "importing", "done", "failed"] as const;
export type AvatarJobStatus = (typeof avatarJobStatuses)[number];

export interface AvatarJobView {
  id: string;
  provider: VideoProvider;
  kind: AvatarJobKind;
  title: string;
  status: AvatarJobStatus;
  error: string | null;
  /** The imported videos (one per language for translations). */
  videoAssetIds: string[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Best guess of a language code (en, de, …) from a provider's language name, for subtitles and search. */
export function languageCode(name: string): string {
  const n = name.trim().toLowerCase();
  if (/^[a-z]{2}(-[a-z]{2})?$/.test(n)) return n.slice(0, 2);
  const known: [string, string][] = [
    ["english", "en"],
    ["german", "de"],
    ["deutsch", "de"],
    ["french", "fr"],
    ["spanish", "es"],
    ["italian", "it"],
    ["dutch", "nl"],
    ["portuguese", "pt"],
  ];
  return known.find(([k]) => n.startsWith(k))?.[1] ?? "en";
}

// ── Studio: what the providers offer ─────────────────────────────────────

/** One page of a provider list; `next` fetches the following page. */
export interface AiPage<T> {
  items: T[];
  next: string | null;
  /** When the whole list was searched: how many match. */
  total?: number;
}

export interface AiAvatar {
  /** What a scene's avatarId takes (HeyGen: a look id). */
  id: string;
  name: string;
  imageUrl: string | null;
  videoUrl: string | null;
  gender: string | null;
  /** The avatar's own voice, if the provider names one. */
  defaultVoiceId: string | null;
  /** Own avatars (digital twins, photo avatars) as opposed to stock ones. */
  own: boolean;
  /** The provider's tags (style, setting), searched along with the name. */
  tags?: string[];
  /** Own avatars: the consent of the person shown (ADR 0288); only `given` may be used. */
  consent?: LikenessStatus | null;
}

export interface AiVoice {
  id: string;
  name: string;
  language: string | null;
  gender: string | null;
  previewUrl: string | null;
  /** Own (cloned) voices: the consent of the person (ADR 0288); only `given` may be used. */
  consent?: LikenessStatus | null;
}

export interface AiTemplate {
  id: string;
  name: string;
  imageUrl: string | null;
}

export interface AiTemplateVariable {
  name: string;
  /** text, image, video, avatar, voice, … as the provider names it. */
  type: string;
  defaultValue: string | null;
}

export interface AiTemplateDetail extends AiTemplate {
  variables: AiTemplateVariable[];
}

export interface AiProviderStatus {
  provider: VideoProvider;
  connected: boolean;
  webhook: boolean;
}

/** Remaining credits at the provider, when it tells us. */
export interface AiCredits {
  remaining: number | null;
}

/** A spoken script drafted from course material, split into scenes. */
export const VideoScriptRequest = z
  .object({
    learningObjectId: z.uuid().optional(),
    presentationId: z.uuid().optional(),
    language: z.string().trim().min(2).max(40).default("en"),
    /** Rough length of the spoken video. */
    minutes: z.number().min(0.5).max(10).default(2),
    scenes: z.number().int().min(1).max(10).default(1),
    instructions: z.string().trim().max(2000).default(""),
  })
  .refine((r) => Boolean(r.learningObjectId) !== Boolean(r.presentationId), {
    message: "give a lesson or a presentation",
  });
export type VideoScriptRequest = z.input<typeof VideoScriptRequest>;

export interface VideoScript {
  scenes: { script: string }[];
}

// ── A presentation as a video ───────────────────────────────────────────

/** The brief for HeyGen's Video Agent, written from a presentation (the trainer can change it before sending). */
export const PresentationVideoPromptRequest = z.object({
  language: z.string().trim().min(2).max(40).default("en"),
  /** Length of the video; from the slides' texts when left out. */
  minutes: z.number().min(0.25).max(30).optional(),
  audience: z.string().trim().max(300).default(""),
  goal: z.string().trim().max(500).default(""),
  tone: z.enum(["professional", "friendly", "energetic", "calm"]).default("professional"),
  orientation: z.enum(["landscape", "portrait"]).default("landscape"),
  /** Describe the look from the deck's design (colours) instead of leaving it to the agent or a HeyGen style. */
  describeStyle: z.boolean().default(true),
  /** Pictures of the slides go along as material (numbered in the prompt). */
  withSlides: z.boolean().default(true),
  /** The slides' texts as the spoken script, scene by scene, instead of letting the agent write it. */
  useScripts: z.boolean().default(true),
  /** What viewers should do at the end. */
  callToAction: z.string().trim().max(300).default(""),
  /** The text per slide as the trainer has it in the dialog (else the presenter's script or the notes), in path order. */
  scripts: z.array(z.string().max(5000)).max(200).optional(),
});
export type PresentationVideoPromptRequest = z.input<typeof PresentationVideoPromptRequest>;

/** Spoken texts the Academy's AI suggests for slides that have none yet (`slides`: their places on the path, from 0). */
export const SlideScriptsRequest = z.object({
  language: z.string().trim().min(2).max(40).default("en"),
  slides: z.array(z.number().int().min(0).max(999)).min(1).max(50),
  /** Rough length per slide. */
  seconds: z.number().int().min(10).max(120).default(30),
});
export type SlideScriptsRequest = z.input<typeof SlideScriptsRequest>;

export interface SlideScripts {
  scripts: { slide: number; script: string }[];
}

/** A look of HeyGen's Video Agent. */
export interface AgentStyle {
  id: string;
  name: string;
  imageUrl: string | null;
}

/** About 140 spoken words a minute; for cost and length estimates before a video is made. */
export const estimateMinutes = (scripts: string[]) =>
  Math.max(0.1, scripts.join(" ").split(/\s+/).filter(Boolean).length / 140);

// ── Live tutor (HeyGen LiveAvatar) ───────────────────────────────────────

export const LiveTutorSettingsRequest = z.object({
  enabled: z.boolean(),
  avatarId: z.string().trim().min(1).max(200),
  /** The avatar's default voice when empty. */
  voiceId: z.string().trim().max(200).nullable().default(null),
  /** Language the tutor listens and speaks in (en, de, …). */
  language: z.string().trim().min(2).max(8).default("en"),
  maxSessionMinutes: z.number().int().min(1).max(30).default(10),
  /** Per learner and day, in this course. */
  dailyMinutes: z.number().int().min(1).max(240).default(30),
});
export type LiveTutorSettingsRequest = z.input<typeof LiveTutorSettingsRequest>;

export interface LiveTutorSettings {
  /** LiveAvatar is connected for the organisation. */
  connected: boolean;
  enabled: boolean;
  avatarId: string | null;
  voiceId: string | null;
  language: string;
  maxSessionMinutes: number;
  dailyMinutes: number;
  /** The course material has been handed to LiveAvatar. */
  contextReady: boolean;
  /** The platform hasn't set up the media server or a relay node yet (PlatformNotSetUp). */
  platformMissing?: boolean;
  contextError: string | null;
  updatedAt: string | null;
}

/** What a learner sees: whether they can talk to the tutor now, and for how long. */
export interface LiveTutorState {
  available: boolean;
  remainingSeconds: number;
  maxSessionSeconds: number;
  /** Set up, but LiveAvatar isn't approved for the live tutor yet (ADR 0311): closed, and why. */
  blocked?: LiveBlock | null;
  /** The platform hasn't set up the media server or a relay node yet (PlatformNotSetUp). */
  platformMissing?: boolean;
}

export const StartLiveTutorRequest = z.object({ pushToTalk: z.boolean().default(false) });
export type StartLiveTutorRequest = z.input<typeof StartLiveTutorRequest>;

/** Our LiveKit room and relay node for this one session (ADR 0335). */
export type LiveTutorSession = LiveAvatarSessionView;

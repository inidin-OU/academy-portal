import { z } from "zod";
import { aiVendors } from "./ai-connections";

/**
 * A person's choices about third parties in the browser (ADR 0292, ePrivacy Art. 5(3) and GDPR
 * Art. 13). Kept with the person (the platform's account, or the organisation's user), each with
 * the time it was made, so it holds on every device and can be shown and withdrawn later.
 *
 * - `embeds`: video players the person allowed to load at once ("always allow YouTube"). Without
 *   an entry a player loads only after a click on its placeholder.
 * - `voiceNotices`: the speech providers whose notice the person has seen before speaking (what is
 *   sent, to whom). A new provider shows the notice again; it is information, not consent.
 * - `notices`: other notices shown once until the person puts them away (ADR 0318), such as the
 *   AI learning companion's note not to enter special categories of data. Information too.
 */
export const embedProviders = ["youtube", "vimeo"] as const;
export const EmbedProvider = z.enum(embedProviders);
export type EmbedProvider = z.infer<typeof EmbedProvider>;

/** Who can hear the person: the AI vendors of their speech tasks, and LiveAvatar (HeyGen) for live avatars. */
export const voiceNoticeVendors = [...aiVendors, "liveavatar"] as const;
export const VoiceNoticeVendor = z.enum(voiceNoticeVendors);
export type VoiceNoticeVendor = z.infer<typeof VoiceNoticeVendor>;

/** Notices shown once per person until they put them away (ADR 0318). */
export const onceNotices = ["companion_sensitive_data"] as const;
export const OnceNotice = z.enum(onceNotices);
export type OnceNotice = z.infer<typeof OnceNotice>;

export interface PrivacyChoicesView {
  /** Provider → when the person chose "always allow". */
  embeds: Partial<Record<EmbedProvider, string>>;
  /** Vendor → when the person saw the notice for it. */
  voiceNotices: Partial<Record<VoiceNoticeVendor, string>>;
  /** Vendor → the notice version the person saw last (ADR 0435); none before versions were kept. */
  voiceNoticeVersions?: Partial<Record<VoiceNoticeVendor, string>>;
  /** Notice → when the person put it away. */
  notices: Partial<Record<OnceNotice, string>>;
}

export const SaveEmbedChoice = z.object({ allowed: z.boolean() }).strict();
export type SaveEmbedChoice = z.infer<typeof SaveEmbedChoice>;

export const SaveVoiceNotice = z
  .object({ vendors: z.array(VoiceNoticeVendor).min(1).max(voiceNoticeVendors.length) })
  .strict();
export type SaveVoiceNotice = z.infer<typeof SaveVoiceNotice>;

/** The vendors' brand names as the notice shows them and the provider register lists them (ADR 0359); `compatible` is an own server. */
export const VOICE_VENDOR_NAMES: Record<Exclude<VoiceNoticeVendor, "compatible">, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  mistral: "Mistral AI",
  gemini: "Google Gemini",
  azure: "Microsoft Azure AI Speech",
  elevenlabs: "ElevenLabs",
  liveavatar: "HeyGen LiveAvatar",
};

/** The longest dictation the web app records, in seconds; the learning app stops there too. */
export const DICTATION_MAX_SECONDS = 110;
/** The longest real-time recognition or voice conversation, in seconds (ADR 0334). */
export const REALTIME_MAX_SECONDS = 900;
/** The longest text read aloud at once. */
export const READ_ALOUD_MAX_CHARS = 4000;

/**
 * What the notice before the microphone says about one vendor (ADR 0435). The facts come from the
 * provider register on the platform's AI; on an organisation's own AI they are null and the
 * organisation's privacy notice applies (GET /v1/me/privacy-notice).
 */
export interface VoiceNoticeVendorView {
  key: VoiceNoticeVendor;
  /** The brand shown; null for an own speech server (`compatible`). */
  name: string | null;
  /** Where the data is processed: an ISO 3166 code or EU. */
  country: string | null;
  /** The safeguard for a transfer outside the EU/EEA. */
  transfer: "eea" | "adequacy" | "dpf" | "scc" | "dpf_scc" | null;
  /** null: as its terms allow (or not known); 0: not stored. */
  retentionDays: number | null;
  /** true: not used to train its models; null: not known. */
  noTraining: boolean | null;
  privacyUrl: string | null;
  /** Changes whenever what the notice says about this vendor changes. */
  noticeVersion: string;
  /** When the person saw the notice for this vendor, and which version they saw last. */
  seen: { at: string; version: string | null } | null;
  /** They saw this very version: no need to show it again. */
  current: boolean;
}

/** GET /v1/me/voice-notice: who hears me, what the notice says, the limits of speaking (ADR 0435). */
export interface MyVoiceNoticeView {
  /** Dictation is open to me. */
  available: boolean;
  whose: "organisation" | "platform";
  /** One version over every vendor's notice. */
  noticeVersion: string;
  vendors: VoiceNoticeVendorView[];
  limits: {
    dictationMinBytes: number;
    dictationMaxBytes: number;
    dictationMaxSeconds: number;
    dictationsPerMinute: number;
    realtimeMaxSeconds: number;
    readAloudMaxChars: number;
    /** Conversation minutes a day (null: no limit), and used today. */
    minutes: { limit: number | null; used: number };
  };
}

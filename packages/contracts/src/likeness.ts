import { z } from "zod";

/**
 * The consent of a real person whose likeness an organisation uses as an own avatar or a cloned
 * voice (ADR 0288, EU AI Act Art. 50): who, when, for what, recorded by an organisation admin, and
 * revocable. Without a given consent, an own avatar or voice can't be used; a revoked one is blocked at once.
 */

/**
 * The providers whose own avatars and voices the Academy uses (ADR 0288, 0315): the AI video
 * providers, Mistral's saved (cloned) voices for reading aloud, and `library`: a recording in the
 * media library, whose speaker's voice HeyGen's translation and Synthesia's dubbing re-voice (the
 * id is the video's id in the library).
 */
export const likenessProviders = ["heygen", "synthesia", "liveavatar", "mistral", "library"] as const;
export const LikenessProvider = z.enum(likenessProviders);
export type LikenessProvider = z.infer<typeof LikenessProvider>;

export const likenessKinds = ["avatar", "voice"] as const;
export const LikenessKind = z.enum(likenessKinds);
export type LikenessKind = z.infer<typeof LikenessKind>;

/** What the person agreed to: their face and body as an avatar, their voice, or both. */
export const likenessCovers = ["avatar", "voice", "both"] as const;
export const LikenessCovers = z.enum(likenessCovers);
export type LikenessCovers = z.infer<typeof LikenessCovers>;

/**
 * Whether an avatar or voice may be used: `given` (a consent is recorded and not revoked),
 * `revoked` (every consent linked to it was revoked: blocked), `missing` (an own avatar or voice
 * without a recorded consent: blocked). Stock avatars and voices of the providers need none (null).
 */
export type LikenessStatus = "given" | "revoked" | "missing";

export const LikenessItem = z.object({
  provider: LikenessProvider,
  kind: LikenessKind,
  /** The avatar's or voice's id at the provider, as the Studio shows it. */
  externalId: z.string().trim().min(1).max(200),
  /** A name to recognise it by (the provider's name of the avatar or voice). */
  label: z.string().trim().max(200).default(""),
});
export type LikenessItem = z.input<typeof LikenessItem>;

const pastDate = z.iso
  .date()
  .refine((d) => d <= new Date().toISOString().slice(0, 10), { message: "the consent can't be given in the future" });

export const RecordLikenessConsentRequest = z
  .object({
    subjectName: z.string().trim().min(2).max(200),
    subjectEmail: z.email().max(320).optional(),
    covers: LikenessCovers,
    /** What the person agreed to: which videos, courses or uses, and for how long. */
    scope: z.string().trim().min(5).max(2000),
    /** The day the person gave their consent. */
    givenOn: pastDate,
    /** Where the signed consent or its record is kept (e.g. "signed form in the HR file, 09.11.2026"). */
    evidenceNote: z.string().trim().max(1000).optional(),
    /** The admin confirms that the person shown gave this consent and that its proof is kept. */
    confirmed: z.literal(true),
    items: z.array(LikenessItem).min(1).max(20),
  })
  .refine((r) => r.items.every((i) => r.covers === "both" || r.covers === i.kind), {
    message: "items: link only what the consent covers (avatar, voice or both)",
  })
  .refine((r) => r.items.every((i) => !(i.provider === "mistral" || i.provider === "library") || i.kind === "voice"), {
    message: "items: Mistral and the media library have voices only",
  });
export type RecordLikenessConsentRequest = z.input<typeof RecordLikenessConsentRequest>;

export const RevokeLikenessConsentRequest = z.object({
  /** Why, and how the revocation came in (e.g. "e-mail from the person on 09.11.2026"). */
  reason: z.string().trim().min(3).max(1000),
});
export type RevokeLikenessConsentRequest = z.input<typeof RevokeLikenessConsentRequest>;

export interface LikenessConsentView {
  id: string;
  subjectName: string;
  subjectEmail: string | null;
  covers: LikenessCovers;
  scope: string;
  givenOn: string;
  evidenceNote: string | null;
  recordedBy: string | null;
  recordedAt: string;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  items: { provider: LikenessProvider; kind: LikenessKind; externalId: string; label: string }[];
}

// ── Deleting at the providers (ADR 0315) ──

/** Where a copy is deleted: the AI video providers, LiveAvatar and Mistral. */
export const providerDeletionProviders = ["heygen", "synthesia", "liveavatar", "mistral"] as const;
export type ProviderDeletionProvider = (typeof providerDeletionProviders)[number];

/** What is deleted there: a video, a translation, a dubbing, an uploaded file, an avatar (HeyGen: a look), a voice, a LiveAvatar context. */
export const providerDeletionKinds = [
  "video",
  "translation",
  "dubbing",
  "asset",
  "avatar",
  "voice",
  "context",
] as const;
export type ProviderDeletionKind = (typeof providerDeletionKinds)[number];

/** Why: a library video, a presentation or a live tutor went, an avatar or voice was deleted, the person shown or the organisation was erased. */
export const providerDeletionReasons = [
  "video_deleted",
  "presentation_deleted",
  "live_tutor_off",
  "likeness_deleted",
  "person_erased",
  "organisation_erased",
  "avatar_context_unused",
] as const;
export type ProviderDeletionReason = (typeof providerDeletionReasons)[number];

/**
 * `queued` (the worker deletes it, retrying), `done`, `failed` (given up after the retries, or the
 * key is gone: retry from the list), `not_supported` (the provider has no way to delete it through
 * its API: it stays in the organisation's account there until deleted there).
 */
export type ProviderDeletionStatus = "queued" | "done" | "failed" | "not_supported";

export interface ProviderDeletionView {
  id: string;
  provider: ProviderDeletionProvider;
  kind: ProviderDeletionKind;
  externalId: string;
  label: string;
  reason: ProviderDeletionReason;
  status: ProviderDeletionStatus;
  attempts: number;
  /** Why it failed: a code (`not_connected`, `key_refused`, `not_deletable`, `provider_refused`), the provider's own text after ": "; or the provider's answer an outage left. */
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

/** What happened at the providers when something was deleted here: one line per provider. */
export interface ProviderCopyOutcome {
  provider: ProviderDeletionProvider;
  /** `queued`: being deleted there too; `not_supported`: the provider keeps it until it is deleted in the account there. */
  status: "queued" | "not_supported";
}

export interface DeleteVideoResponse {
  atProviders: ProviderCopyOutcome[];
}

/** Deleting an avatar or voice of the register at its provider (the consent record itself stays: it is the proof). */
export const DeleteLikenessAtProviderRequest = z.object({
  provider: LikenessProvider,
  kind: LikenessKind,
  externalId: z.string().trim().min(1).max(200),
});
export type DeleteLikenessAtProviderRequest = z.input<typeof DeleteLikenessAtProviderRequest>;

/** The error codes of the media filter (ADR 0288) and of the consent register. */
export const mediaSafetyCodes = ["media_sexual_minor", "media_intimate_real_person", "media_provider_flagged"] as const;
export type MediaSafetyCode = (typeof mediaSafetyCodes)[number];

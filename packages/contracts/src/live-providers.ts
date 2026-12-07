import { z } from "zod";

/**
 * Approval of the live providers (ADR 0311). In a live mode the browser connects
 * straight to the provider: the provider sees the person's address and hears them as they speak. Each
 * provider and mode is offered only once its owner (the platform, or the organisation whose provider
 * it is) recorded the legal basis, the data processing agreement (Art. 28 GDPR), the transfer basis
 * for a third country (Chapter V GDPR) and the data flows. Without that record the mode is blocked.
 */

/**
 * The live modes: a live conversation (OpenAI Realtime, speech-to-speech; also the language
 * trainer's), real-time recognition in the conversation mode (Mistral; text appears while the
 * person speaks), the live tutor of a course and the presenter of a presentation (LiveAvatar).
 */
export const liveModes = ["live_conversation", "live_transcription", "live_tutor", "presenter"] as const;
export const LiveMode = z.enum(liveModes);
export type LiveMode = z.infer<typeof LiveMode>;

/** The providers the browser connects to in a live mode. */
export const liveProviders = ["openai", "mistral", "liveavatar"] as const;
export const LiveProvider = z.enum(liveProviders);
export type LiveProvider = z.infer<typeof LiveProvider>;

/** Which provider serves which mode (the code offers no other pairs). */
export const LIVE_MODE_PROVIDERS: Record<LiveMode, readonly LiveProvider[]> = {
  live_conversation: ["openai"],
  live_transcription: ["mistral"],
  live_tutor: ["liveavatar"],
  presenter: ["liveavatar"],
};

/** The pairs to record, in the order shown. */
export const LIVE_PAIRS: readonly { mode: LiveMode; provider: LiveProvider }[] = liveModes.flatMap((mode) =>
  LIVE_MODE_PROVIDERS[mode].map((provider) => ({ mode, provider })),
);

/** Whose provider a mode uses: LiveAvatar is always the organisation's own key. */
export const liveModeOwners: Record<LiveMode, readonly ("platform" | "organisation")[]> = {
  live_conversation: ["platform", "organisation"],
  live_transcription: ["platform", "organisation"],
  live_tutor: ["organisation"],
  presenter: ["organisation"],
};

/**
 * How personal data reaches a provider outside the EU/EEA: not at all (`eu_only`), under an adequacy
 * decision (for the US: the Data Privacy Framework, with the certified entity and product named),
 * standard contractual clauses (Art. 46(2)(c)), or another Art. 46 safeguard (`other`, named).
 */
export const liveTransferBases = ["eu_only", "adequacy", "scc", "other"] as const;
export const LiveTransferBasis = z.enum(liveTransferBases);
export type LiveTransferBasis = z.infer<typeof LiveTransferBasis>;

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const SaveLiveApprovalRequest = z
  .object({
    /** For example: "Art. 6(1)(b) GDPR for free learners; the organisation's own basis for its staff". */
    legalBasis: text(3, 2000),
    /** The data processing agreement: its name, date and where it is filed. */
    dpaReference: text(3, 1000),
    transferBasis: LiveTransferBasis,
    /** The entity and product the basis covers (e.g. the DPF-certified company and its service), or where it is processed. */
    transferDetails: text(3, 2000),
    /** What goes where: audio, transcript, address, how long the provider keeps it, no training. */
    dataFlows: text(3, 4000),
    /** When to check it again (optional). */
    reviewOn: z.iso.date().nullable().optional(),
  })
  .strict();
export type SaveLiveApprovalRequest = z.input<typeof SaveLiveApprovalRequest>;

export const LiveApprovalParams = z
  .object({ provider: LiveProvider, mode: LiveMode })
  .refine((p) => LIVE_MODE_PROVIDERS[p.mode].includes(p.provider), {
    message: "this provider does not serve this live mode",
  });

export interface LiveApprovalView {
  provider: LiveProvider;
  mode: LiveMode;
  legalBasis: string;
  dpaReference: string;
  transferBasis: LiveTransferBasis;
  transferDetails: string;
  dataFlows: string;
  reviewOn: string | null;
  recordedBy: string | null;
  recordedAt: string;
  updatedBy: string | null;
  updatedAt: string;
}

/** One provider and mode of an owner: recorded (with its entry) or not (blocked). */
export interface LivePairView {
  provider: LiveProvider;
  mode: LiveMode;
  approval: LiveApprovalView | null;
}

export interface LiveApprovalsView {
  pairs: LivePairView[];
}

/**
 * Why a live mode is closed although it is set up: its provider isn't approved by the owner yet
 * (`not_approved`), or the mode can't run through our own servers yet (`not_relayed`, ADR 0334; since
 * ADR 0335 no mode is left there). For a live avatar the block may name OpenAI's live conversation:
 * its voice comes from there. `recordIn` points the person who can record
 * an approval there (an organisation's admins: the portal; the platform's admins and operations:
 * the admin console); for everyone else, and for `not_relayed`, it is null.
 */
/**
 * A live avatar's session (the live tutor, the presenter; ADR 0335) as the browser gets it: our own
 * LiveKit room to watch the avatar in (watch and listen only), and our relay node for the microphone
 * and the conversation's events. No provider token or address.
 */
export interface LiveAvatarSessionView {
  id: string;
  maxSeconds: number;
  /** Our LiveKit server's address and a token for this session's room. */
  media: { url: string; token: string };
  /** Our relay node: the address, the one-time ticket (first message), until when it works, and the microphone's rate (PCM16). */
  relay: { url: string; ticket: string; connectBy: string; sampleRate: number };
}

export interface LiveBlock {
  reason: "not_approved" | "not_relayed";
  mode: LiveMode;
  provider: LiveProvider;
  owner: "platform" | "organisation";
  recordIn: "portal" | "console" | null;
}

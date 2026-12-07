import { z } from "zod";

// ── The review model and the protection mode of knowledge sources (ADR 0482) ──

/** The servers a review model may run on: an organisation's own, never a cloud vendor's API. */
export const reviewServers = ["vllm", "ollama", "llamacpp"] as const;
export type ReviewServer = (typeof reviewServers)[number];

export const reviewStates = ["ok", "changed", "failed"] as const;
export type ReviewState = (typeof reviewStates)[number];

/** An organisation's review model as its administrators see it; the key is never shown. */
export interface KnowledgeReviewConnectionView {
  url: string;
  model: string;
  server: ReviewServer | null;
  /** The address and the first characters of the certificate's SHA-256, as last checked. */
  address: string | null;
  certificate: string | null;
  /** ok; changed: the address or certificate differ from the last check (confirm again); failed: not reachable. */
  state: ReviewState;
  error: string | null;
  checkedAt: string | null;
  declaredAt: string;
  declaredBy: string | null;
  hasKey: boolean;
}

/**
 * The review model the platform runs for an organisation in its own network (ADR 0486), as the
 * organisation's administrators see it: the model and the server software, never the address or
 * the key. The operator sets it in the console; the organisation switches it on and off. While it
 * is on it serves in place of the organisation's own review model, which is kept.
 */
export interface KnowledgeReviewManagedView {
  model: string;
  server: ReviewServer | null;
  state: ReviewState;
  checkedAt: string | null;
  /** When the operator set it. */
  setAt: string;
  /** The organisation's switch: on, it serves; off, the organisation's own review model (if any) does. */
  enabled: boolean;
  switchedAt: string | null;
  switchedBy: string | null;
}

/** The organisation's switch for the review model the platform runs for it (ADR 0486). */
export const SwitchKnowledgeReviewManaged = z.object({ enabled: z.boolean() });
export type SwitchKnowledgeReviewManaged = z.infer<typeof SwitchKnowledgeReviewManaged>;

/**
 * Setting the review model: the address of the server (https), its key, the model, and the
 * administrator's confirmation that the server is the organisation's and gives nothing to others.
 * A key left out keeps the one set.
 */
export const SaveKnowledgeReviewConnection = z.object({
  url: z.url().max(500),
  apiKey: z.string().trim().min(8).max(500).optional(),
  model: z.string().trim().min(1).max(200),
  declared: z.literal(true),
});
export type SaveKnowledgeReviewConnection = z.infer<typeof SaveKnowledgeReviewConnection>;

export const knowledgeProtectionStates = ["off", "requested", "on", "declined"] as const;
export type KnowledgeProtectionState = (typeof knowledgeProtectionStates)[number];

/** The four parts of the declaration the operator checks before switching the protection mode on. */
export const RequestKnowledgeProtection = z.object({
  /** Organisation and responsibility: who asks, the data protection contact. */
  responsibility: z.string().trim().min(20).max(3000),
  /** Purpose and legal basis: what for, whose data, Art. 6 and the Art. 9 exception, the DPIA. */
  purposeBasis: z.string().trim().min(20).max(3000),
  /** Contract and data flow: processors, the review model's server, where data lies, deletion. */
  contractFlow: z.string().trim().min(20).max(3000),
  /** Readiness: the review model tested, who approves, who may see what. */
  readiness: z.string().trim().min(20).max(3000),
  confirmed: z.literal(true),
});
export type RequestKnowledgeProtection = z.infer<typeof RequestKnowledgeProtection>;

export interface KnowledgeProtectionView {
  state: KnowledgeProtectionState;
  /** The last request, if any: when it was made and, once decided, the operator's note. */
  request: {
    requestedAt: string;
    decidedAt: string | null;
    decision: "approved" | "declined" | null;
    note: string | null;
  } | null;
}

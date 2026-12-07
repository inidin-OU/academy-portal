import type { I18n, MessageKey } from "@/lib/i18n";

/**
 * Parts of the portal that work only once the platform has set them up in the console (an app at a
 * provider, its keys, a platform switch). Where one is missing, the part says so and offers a ticket
 * asking the platform for it (components/platform-not-set-up.tsx); `?request=<feature>` on
 * /help/tickets/new fills that ticket in.
 */
export const platformFeatures = [
  "slack",
  "stripe",
  "mollie",
  "mangopay",
  "adyen",
  "viva",
  "liveMedia",
  "companionAi",
] as const;
export type PlatformFeature = (typeof platformFeatures)[number];

/** The feature's name inside the hint and the ticket; product names stay as they are. */
const names: Record<PlatformFeature, MessageKey> = {
  slack: "tickets.platformSetup.features.slack",
  stripe: "tickets.platformSetup.features.stripe",
  mollie: "tickets.platformSetup.features.mollie",
  mangopay: "tickets.platformSetup.features.mangopay",
  adyen: "tickets.platformSetup.features.adyen",
  viva: "tickets.platformSetup.features.viva",
  liveMedia: "tickets.platformSetup.features.liveMedia",
  companionAi: "tickets.platformSetup.features.companionAi",
};

export const platformFeatureName = (t: I18n["t"], feature: PlatformFeature) => t(names[feature]);

/**
 * A feature asked for by a single learner rather than an organisation's administrator: its hint and
 * ticket have words of their own (one person, "I"), the others share the organisation's.
 */
const ownWords: Partial<Record<PlatformFeature, { missing: MessageKey; subject: MessageKey; body: MessageKey }>> = {
  companionAi: {
    missing: "tickets.platformSetup.companion.missing",
    subject: "tickets.platformSetup.companion.subject",
    body: "tickets.platformSetup.companion.body",
  },
};

/** The hint's sentence, and the ticket's subject and text, for this feature. */
export function platformRequestTexts(t: I18n["t"], feature: PlatformFeature) {
  const own = ownWords[feature];
  if (own) return { missing: t(own.missing), subject: t(own.subject), body: t(own.body) };
  const name = platformFeatureName(t, feature);
  return {
    missing: t("tickets.platformSetup.missing", { name }),
    subject: t("tickets.platformSetup.subject", { name }),
    body: t("tickets.platformSetup.body", { name }),
  };
}

export const isPlatformFeature = (value: string | null): value is PlatformFeature =>
  (platformFeatures as readonly string[]).includes(value ?? "");

/**
 * What the new-ticket page's address asks for (its query string): ?category=complaint opens a
 * complaint about the platform (from Admin → Organisation → Contracts); ?request=slack comes from a
 * part the platform hasn't set up yet and asks for it. Unknown requests are ignored.
 */
export function ticketAskedFor(search: string): { complaint: boolean; request: PlatformFeature | null } {
  const query = new URLSearchParams(search);
  const request = query.get("request");
  return { complaint: query.get("category") === "complaint", request: isPlatformFeature(request) ? request : null };
}

/** The new-ticket page with the request filled in; `from` is where the person was, as other links do. */
export const platformRequestHref = (feature: PlatformFeature, from: string) =>
  `/help/tickets/new?request=${feature}&from=${encodeURIComponent(from)}`;

import { describe, expect, it } from "vitest";
import en from "@/lib/i18n/messages/en";
import type { I18n } from "@/lib/i18n";
import {
  isPlatformFeature,
  platformFeatures,
  platformRequestHref,
  platformRequestTexts,
  ticketAskedFor,
} from "@/lib/platform-features";

/** Says which text and which name it was asked for. */
const t = ((key: string, params?: { name?: string }) => (params?.name ? `${key}(${params.name})` : key)) as I18n["t"];

describe("parts the platform hasn't set up", () => {
  it("links the ticket with the request and where the person was", () => {
    expect(platformRequestHref("slack", "/admin#integrations/chat/slack")).toBe(
      "/help/tickets/new?request=slack&from=%2Fadmin%23integrations%2Fchat%2Fslack",
    );
  });

  it("takes only known requests from the address", () => {
    expect(isPlatformFeature("slack")).toBe(true);
    expect(isPlatformFeature("anything")).toBe(false);
    expect(isPlatformFeature(null)).toBe(false);
  });

  it("names every feature in the catalog", () => {
    const names = en.tickets.platformSetup.features as Record<string, string>;
    for (const feature of platformFeatures) expect(names[feature], feature).toBeTruthy();
  });

  it("asks for the companion in a learner's own words, for the others in the organisation's", () => {
    expect(platformRequestTexts(t, "companionAi")).toEqual({
      missing: "tickets.platformSetup.companion.missing",
      subject: "tickets.platformSetup.companion.subject",
      body: "tickets.platformSetup.companion.body",
    });
    expect(platformRequestTexts(t, "slack").subject).toBe(
      "tickets.platformSetup.subject(tickets.platformSetup.features.slack)",
    );
  });

  it("reads what the new-ticket address asks for", () => {
    expect(ticketAskedFor("?request=companionAi&from=%2Flearning")).toEqual({
      complaint: false,
      request: "companionAi",
    });
    expect(ticketAskedFor("?category=complaint")).toEqual({ complaint: true, request: null });
    expect(ticketAskedFor("?request=anything")).toEqual({ complaint: false, request: null });
    expect(ticketAskedFor("")).toEqual({ complaint: false, request: null });
  });
});

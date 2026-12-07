"use client";

import { useEffect, useState } from "react";
import type { MyFeatures } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

/** One request per sign-in, shared by every component that asks. */
const cache = new Map<string, Promise<MyFeatures>>();
/** Components showing features, told when they change. */
const listeners = new Set<() => void>();

/**
 * What the portal offers the signed-in person (e.g. the AI companion, which runs on the platform's
 * AI for free learners, also in their own session without an organisation, and which an
 * organisation turns on for its students and mentees, and whether the organisation
 * connected a language model, which every other AI feature needs). Null while loading: show
 * nothing optional until it's known.
 */
export function useFeatures(): MyFeatures | null {
  const { session } = useAuth();
  const [features, setFeatures] = useState<MyFeatures | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const again = () => setVersion((v) => v + 1);
    listeners.add(again);
    return () => {
      listeners.delete(again);
    };
  }, []);
  useEffect(() => {
    if (!session) return;
    let live = true;
    let request = cache.get(session.token);
    if (!request) {
      // The switches per AI function stay on here: no organisation's switch applies to a platform
      // account, and the server refuses a function that is off anyway (ADR 0291).
      const none: MyFeatures = {
        processingRestricted: false,
        aiCompanion: false,
        companionNotSetUp: false,
        companionOrgMissing: null,
        platformAi: false,
        practice: false,
        languageModel: false,
        knowledgeSources: false,
        companyKnowledge: false,
        askKnowledge: false,
        companionVoice: false,
        companionOrganisationAi: false,
        placement: true,
        languageFeedback: true,
      };
      // A platform account's own session asks too: the companion is on for free learners (ADR 0340).
      request = api.myFeatures(session.token).catch(() => none);
      cache.set(session.token, request);
    }
    void request.then((f) => live && setFeatures(f));
    return () => {
      live = false;
    };
  }, [session, version]);
  return features;
}

/** After an admin changes what's offered: ask again, also where it's already shown (the menu). */
export const forgetFeatures = () => {
  cache.clear();
  for (const again of listeners) again();
};

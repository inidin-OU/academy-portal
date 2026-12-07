"use client";

import { useEffect, useState } from "react";
import type { MySpeechRecognitionView, SpeechRecognitionBy } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { I18n } from "@/lib/i18n";
import { vendorList } from "@/lib/privacy-choices";

/** Asked once per session: who turns speech into text in my organisation (ADR 0318). */
const views = new Map<string, Promise<MySpeechRecognitionView | null>>();

/** Who transcribes recordings and live captions for me, or null while loading or unknown. */
export function useSpeechRecognition(): MySpeechRecognitionView | null {
  const { session } = useAuth();
  const token = session?.token;
  const [view, setView] = useState<MySpeechRecognitionView | null>(null);
  useEffect(() => {
    if (!token) return;
    let live = true;
    let asked = views.get(token);
    if (!asked) {
      asked = api.mySpeechRecognition(token).catch(() => (views.delete(token), null));
      views.set(token, asked);
    }
    void asked.then((v) => live && setView(v));
    return () => {
      live = false;
    };
  }, [token]);
  return view;
}

/** "Mistral AI, your organisation's speech recognition": the providers and whose they are. */
export function recognisedBy(
  i18n: Pick<I18n, "t" | "locale">,
  by: SpeechRecognitionBy,
): { providers: string; whose: string } {
  return {
    providers: vendorList(i18n, by.vendors),
    whose: i18n.t(by.whose === "platform" ? "voice.recognition.platform" : "voice.recognition.organisation"),
  };
}

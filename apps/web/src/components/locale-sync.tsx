"use client";

import { useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { isLocale, useI18n } from "@/lib/i18n";

/**
 * After signing in, the language saved in the person's account wins. An account without one gets
 * the language the portal shows (the browser's), so the AI hears and answers in it (ADR 0208).
 * Times are shown in the zone the person chose, else the device's (ADR 0535 addendum Z6).
 */
export function LocaleSync() {
  const { session, signIn } = useAuth();
  const { locale, setLocale, setZone } = useI18n();
  const applied = useRef<string | null>(null);
  const chosenZone = session?.user.timeZone ?? null;
  useEffect(() => setZone(chosenZone), [chosenZone, setZone]);
  useEffect(() => {
    const saved = session?.user.locale;
    if (!session || applied.current === session.token) return;
    applied.current = session.token;
    if (isLocale(saved)) {
      if (saved !== locale) setLocale(saved);
      return;
    }
    signIn({ ...session, user: { ...session.user, locale } });
    void api.updateMe(session.token, { locale }).catch(() => {});
  }, [session, locale, setLocale, signIn]);
  return null;
}

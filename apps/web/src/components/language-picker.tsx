"use client";

import { LOCALES, LOCALE_NAMES, useI18n, type Locale } from "@/lib/i18n";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

/** Language switch; saved to the person's account when signed in. */
export function LanguagePicker({ className, compact }: { className?: string; compact?: boolean }) {
  const { locale, setLocale, t } = useI18n();
  const { session, signIn } = useAuth();

  function change(next: Locale) {
    setLocale(next);
    if (session) {
      signIn({ ...session, user: { ...session.user, locale: next } });
      void api.updateMe(session.token, { locale: next }).catch(() => {});
    }
  }

  return (
    <label className={`flex items-center gap-2 text-sm ${className ?? ""}`}>
      <span aria-hidden>🌐</span>
      <span className={compact ? "sr-only" : "text-slate-600 dark:text-slate-400"}>{t("common.language")}</span>
      <select
        value={locale}
        onChange={(e) => change(e.target.value as Locale)}
        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-900"
      >
        {LOCALES.map((l) => (
          <option key={l} value={l} lang={l}>
            {LOCALE_NAMES[l]}
          </option>
        ))}
      </select>
    </label>
  );
}

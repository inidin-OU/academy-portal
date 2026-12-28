"use client";

// The error page when the portal's frame itself failed, in the browser's language; the error is reported (ADR 0669).
import { useEffect } from "react";
import Link from "next/link";
import { reportPageError } from "@/components/error-reports";
import en from "@/lib/i18n/messages/en/mascot";
import de from "@/lib/i18n/messages/de/mascot";
import fr from "@/lib/i18n/messages/fr/mascot";
import es from "@/lib/i18n/messages/es/mascot";
import it from "@/lib/i18n/messages/it/mascot";
import et from "@/lib/i18n/messages/et/mascot";
import { NeutralMascot } from "@/components/mascot/neutral";
import "./globals.css";

const TEXTS = { en, de, fr, es, it, et };

/** The browser's language among the portal's, English otherwise. */
const languageOf = (): keyof typeof TEXTS => {
  const l = (typeof navigator === "undefined" ? "en" : navigator.language).slice(0, 2).toLowerCase();
  return l in TEXTS ? (l as keyof typeof TEXTS) : "en";
};

/**
 * When even the frame of the portal failed (ADR 0368): its own page, without the portal's
 * providers, so it shows the neutral figure with its oops pose, a retry and a way back. The error
 * goes to the console's events store without a session, which the failed frame held (ADR 0669).
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const lang = languageOf();
  useEffect(() => reportPageError(error, window.location.pathname, {}, false), [error]);
  const t = TEXTS[lang].error;
  return (
    <html lang={lang}>
      <body>
        <main
          className="flex min-h-dvh items-center justify-center bg-white px-4 py-10 text-slate-900"
          data-testid="global-error"
        >
          <div className="w-full max-w-md space-y-4 text-center">
            <div className="flex justify-center">
              <NeutralMascot slot="pose.oops" size={120} />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-brand-600">{t.title}</h1>
            <p className="text-slate-600">{t.text}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => reset()}
                className="inline-flex rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:border-brand-500"
              >
                {t.retry}
              </button>
              <Link
                href="/"
                className="inline-flex rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              >
                {TEXTS[lang].notFound.back}
              </Link>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}

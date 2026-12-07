"use client";

import Link from "next/link";
import { LANGUAGES, type PreparedLocale } from "@academy/contracts";
import { adminHref } from "@/lib/admin-parts";
import { useI18n } from "@/lib/i18n";

/** A language Mistral does not read (ADR 0238): the assistants speak it only with OpenAI or Azure, otherwise English. */
export const speechLimited = (code: string) => LANGUAGES[code as PreparedLocale]?.speech.mistral === false;

/**
 * A note under a language choice for such a language: for the person choosing it (`self`), or for an
 * administrator choosing it for one person or for an import, with a link to the AI set-up. Without
 * `locale`, the portal language.
 */
export function SpeechLimitHint({
  locale: chosen,
  audience,
  className,
}: {
  locale?: string;
  audience: "self" | "person" | "people";
  className?: string;
}) {
  const { t, locale: ui } = useI18n();
  const locale = chosen ?? ui;
  if (!speechLimited(locale)) return null;
  const language =
    new Intl.DisplayNames([ui], { type: "language" }).of(locale) ?? LANGUAGES[locale as PreparedLocale].native;
  const text =
    audience === "self"
      ? t("voice.speechLimit.self", { language })
      : audience === "person"
        ? t("voice.speechLimit.person", { language })
        : t("voice.speechLimit.people", { language });
  return (
    <p
      role="note"
      className={`mt-2 max-w-2xl rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300 ${className ?? ""}`}
      data-testid="speech-limit-hint"
    >
      {text}
      {audience !== "self" && (
        <>
          {" "}
          <Link href={`${adminHref("integrations")}#ai`} className="font-medium underline">
            {t("voice.speechLimit.setup")}
          </Link>
        </>
      )}
    </p>
  );
}

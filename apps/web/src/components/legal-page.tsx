"use client";

import { PublicShell, useDocumentTitle } from "@/components/catalog";
import type { LegalBlockView } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

/** A legal text the operator wrote (ADR 0269), in `language`; a note says so when it isn't the reader's language. */
export function LegalPage({
  title,
  blocks,
  stand,
  language = "de",
}: {
  title: string;
  blocks: LegalBlockView[];
  stand?: string | null;
  language?: string;
}) {
  const { t, locale } = useI18n();
  useDocumentTitle(title);
  return (
    <PublicShell homeHref="/">
      <article className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
        <h1 className="text-3xl font-bold tracking-tight text-brand-600 sm:text-4xl">{title}</h1>
        {locale !== language && language === "de" && (
          <p className="mt-3 text-sm text-slate-500">{t("common.imprintNote")}</p>
        )}
        <div lang={language} className="mt-8 space-y-8 text-slate-700">
          {stand && <p className="text-sm text-slate-500">{stand}</p>}
          {blocks.map((block, i) => (
            <section key={i} className="space-y-3">
              {block.heading && <h2 className="text-lg font-semibold text-brand-600">{block.heading}</h2>}
              {block.paragraphs.map((lines, j) => (
                <p key={j} className="leading-relaxed">
                  {lines.map((line, k) => (
                    <span key={k} className="block">
                      {line}
                    </span>
                  ))}
                </p>
              ))}
            </section>
          ))}
        </div>
      </article>
    </PublicShell>
  );
}

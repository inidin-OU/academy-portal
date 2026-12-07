"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { DocumentTranslator } from "@/components/document-translation";
import { Translator } from "@/components/translation";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** Texts and whole documents translated with the organisation's DeepL. */
export default function TranslatePage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const router = useRouter();

  useEffect(() => {
    if (session && !can(session.user, "teach")) router.replace("/home");
  }, [session, router]);

  if (!session) return null;
  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("nav.translate")}</h1>
        <p className="mt-1 max-w-2xl text-slate-600 dark:text-slate-400">{t("translate.pageSubtitle")}</p>
      </div>
      <Translator>
        <DocumentTranslator />
      </Translator>
    </div>
  );
}

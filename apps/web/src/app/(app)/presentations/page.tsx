"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Presentations } from "@/components/studio/presentations";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** The organisation's presentations: build one on the canvas, upload a PDF or import PowerPoint. */
export default function PresentationsPage() {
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
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("nav.presentations")}</h1>
        <p className="mt-1 max-w-2xl text-slate-600 dark:text-slate-400">{t("studio.presentations.subtitle")}</p>
      </div>
      <Presentations />
    </div>
  );
}

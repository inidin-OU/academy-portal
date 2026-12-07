"use client";

import { AllNotes } from "@/components/learner-notes";
import { useI18n } from "@/lib/i18n";

export default function NotesPage() {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("portal.notes.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("portal.notes.subtitle")}</p>
      </div>
      <AllNotes />
    </div>
  );
}

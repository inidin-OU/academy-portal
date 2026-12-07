// After a session: a moderator's review of an AI-drafted answer to a question.
"use client";

import { useState } from "react";
import type { Question } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useLiveErrorText } from "@/components/live-panels";
import { Button, ErrorText } from "@/components/ui";
import { MascotStill } from "@/components/mascot";

/** Moderator review of an AI-drafted answer: publish as is, edit then publish, or discard. */
export function DraftReview({
  sessionId,
  question,
  onDone,
}: {
  sessionId: string;
  question: Question;
  onDone: () => void;
}) {
  const { session: auth } = useAuth();
  const { t } = useI18n();
  const errorText = useLiveErrorText();
  const [text, setText] = useState(question.aiDraft ?? "");
  const [error, setError] = useState<string | null>(null);
  const review = async (action: "approve" | "discard") => {
    if (!auth) return;
    try {
      await api.reviewDraft(
        auth.token,
        sessionId,
        question.id,
        action,
        action === "approve" && text !== question.aiDraft ? text : undefined,
      );
      onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-dashed border-brand-500/50 bg-brand-50/50 p-3 dark:bg-brand-700/10">
      {/* The mascot with the live area's headset beside the AI draft's label (ADR 0373). */}
      <p className="flex items-center gap-2 text-xs font-medium text-brand-700 dark:text-brand-100">
        <MascotStill slot="role.live.portrait" size={24} className="rounded-full" />
        {t("live.summary.draftTitle")}
      </p>
      <p className="text-xs text-slate-500">{t("live.followUp.toEveryone")}</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        aria-label={t("live.summary.draftLabel")}
        className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900"
      />
      <ErrorText error={error} />
      <div className="flex gap-2">
        <Button onClick={() => review("approve")} disabled={!text.trim()}>
          {t("live.summary.publish")}
        </Button>
        <Button variant="ghost" onClick={() => review("discard")}>
          {t("live.summary.discard")}
        </Button>
      </div>
    </div>
  );
}

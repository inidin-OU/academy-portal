"use client";
// In the lesson form (ADR 0595): a new presentation made in the course's design, chosen for the lesson at once.

import Link from "next/link";
import { useState } from "react";
import { deckLabels } from "@/components/presentations/deck-labels";
import { useCourseDesign } from "@/components/course-look";
import { Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { templateDeck } from "@/lib/deck";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** Makes a deck with a title slide and three content slides in the course's design; `onMade` gets its id. */
export function NewCourseDeck({
  courseId,
  title,
  chosenId,
  onMade,
}: {
  courseId: string;
  /** The lesson's title, the deck's title and topic. */
  title: string;
  /** The presentation the lesson shows now: when it is the one made here, a link opens it. */
  chosenId: string;
  onMade: (id: string) => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const design = useCourseDesign(courseId);
  const [made, setMade] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function make() {
    if (!session || !design) return;
    setBusy(true);
    setError(null);
    try {
      const topic = title.trim() || t("courseDesign.newDeck.untitled");
      const deck = templateDeck("linear", deckLabels(t, topic), design.design);
      const { presentation } = await api.createPresentation(session.token, { kind: "canvas", title: topic, deck });
      setMade(presentation.id);
      onMade(presentation.id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="secondary"
        className="px-3 py-1.5 text-sm"
        disabled={busy || !design}
        onClick={make}
      >
        {t("courseDesign.newDeck.make")}
      </Button>
      {made && made === chosenId && (
        <Link href={`/presentations/${made}`} target="_blank" className="text-sm text-teal-700 underline">
          {t("courseDesign.newDeck.open")}
        </Link>
      )}
      <ErrorText error={error} />
    </div>
  );
}

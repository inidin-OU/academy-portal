"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, ErrorText, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type Place = { slide?: number; positionMs?: number };

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * A question to the course's trainers about this lesson. It goes to their inbox with where the
 * learner is: the slide, or the moment in the video (read again when the slide changes, when the
 * text box gets focus and when sending).
 */
export function AskQuestion({
  learningObjectId,
  where,
  slide,
}: {
  learningObjectId: string;
  where: () => Place;
  slide?: number | null;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [text, setText] = useState("");
  const [at, setAt] = useState<Place>(where);
  const [withPlace, setWithPlace] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- Re-reads the place on a slide change only; `where` is new on each render, and each read sets a new object, so listing it would loop.
  useEffect(() => setAt(where()), [slide]);

  const place =
    at.slide !== undefined
      ? t("learn.ask.atSlide", { n: at.slide + 1 })
      : at.positionMs !== undefined
        ? t("learn.ask.atTime", { time: clock(at.positionMs) })
        : null;

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!session || !text.trim()) return;
    const now = where();
    setAt(now);
    setBusy(true);
    setError(null);
    try {
      const { id } = await api.askAboutLesson(session.token, learningObjectId, {
        text: text.trim(),
        ...(withPlace ? now : {}),
      });
      setSent(id);
      setText("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <Card className="space-y-2" role="status">
        <p className="font-medium">{t("learn.ask.sent")}</p>
        <p className="text-sm text-slate-500">{t("learn.ask.sentHint")}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <Link
            href={`/inbox?c=${sent}`}
            className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-400"
          >
            {t("learn.ask.openInbox")} →
          </Link>
          <button
            type="button"
            onClick={() => setSent(null)}
            className="ml-auto text-sm text-slate-500 hover:underline"
          >
            {t("learn.ask.another")}
          </button>
        </div>
      </Card>
    );
  }
  return (
    <Card>
      <form onSubmit={send} className="space-y-3">
        <div>
          <h2 className="font-semibold">{t("learn.ask.title")}</h2>
          <p className="text-sm text-slate-500">{t("learn.ask.hint")}</p>
        </div>
        <Textarea
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setAt(where())}
          maxLength={10_000}
          placeholder={t("learn.ask.placeholder")}
          aria-label={t("learn.ask.title")}
        />
        {place && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={withPlace} onChange={(e) => setWithPlace(e.target.checked)} />
            {t("learn.ask.withPlace", { place })}
          </label>
        )}
        <ErrorText error={error} />
        <div className="flex justify-end">
          <Button type="submit" disabled={busy || !text.trim()}>
            {t("learn.ask.send")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

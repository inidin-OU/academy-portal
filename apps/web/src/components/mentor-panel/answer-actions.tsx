"use client";

/** The controls under an answer: rating, reading aloud with its error, and the way to the language trainer. */
import type { MentorMessage } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { AiAnswerIcon } from "../ai-answer-icons";
import { languageName } from "./common";

/** The panel's reading-aloud state and the actions on an answer, the same for every answer. */
export interface AnswerActionState {
  /** The answer being read aloud (loading: its audio is on the way). */
  reading: { id: string; loading: boolean } | null;
  readError: { id: string; text: string } | null;
  /** Reading aloud is switched on for the companion. */
  voice: boolean | undefined;
  onRate: (message: MentorMessage, rating: 1 | -1) => void;
  onReadAloud: (message: MentorMessage) => void;
}

/** Thumbs up and down, the read-aloud button where the voice is on, and a failed read's message. */
export function AnswerActions({
  message: m,
  reading,
  readError,
  voice,
  onRate,
  onReadAloud,
}: AnswerActionState & { message: MentorMessage }) {
  const { t } = useI18n();
  return (
    <>
      <div className="mt-1 flex gap-1 text-xs text-slate-400">
        <button
          type="button"
          aria-label={t("mentor.helpful")}
          title={t("mentor.helpful")}
          aria-pressed={m.feedback === 1}
          onClick={() => onRate(m, 1)}
          className={`rounded p-0.5 ${m.feedback === 1 ? "text-emerald-600" : "hover:text-slate-600"}`}
        >
          <AiAnswerIcon name="thumbs-up" />
        </button>
        <button
          type="button"
          aria-label={t("mentor.notHelpful")}
          title={t("mentor.notHelpful")}
          aria-pressed={m.feedback === -1}
          onClick={() => onRate(m, -1)}
          className={`rounded p-0.5 ${m.feedback === -1 ? "text-red-600" : "hover:text-slate-600"}`}
        >
          <AiAnswerIcon name="thumbs-down" />
        </button>
        {voice && <ReadAloudButton message={m} reading={reading} onReadAloud={onReadAloud} />}
      </div>
      {readError?.id === m.id && (
        <p className="mt-1 text-xs text-red-700 dark:text-red-400" role="alert">
          {readError.text}
        </p>
      )}
    </>
  );
}

/** Reads the answer aloud; while it sounds (or its audio loads) the same button stops it. */
function ReadAloudButton({
  message: m,
  reading,
  onReadAloud,
}: Pick<AnswerActionState, "reading" | "onReadAloud"> & { message: MentorMessage }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-label={reading?.id === m.id ? t("mentor.stopReading") : t("mentor.readAloud")}
      title={reading?.id === m.id ? t("mentor.stopReading") : t("mentor.readAloud")}
      aria-busy={reading?.id === m.id && reading.loading}
      onClick={() => onReadAloud(m)}
      className={`ml-1 rounded p-0.5 ${reading?.id === m.id ? "text-brand-600 dark:text-brand-100" : "hover:text-slate-600"}`}
      data-testid="mentor-read-aloud"
    >
      {reading?.id === m.id ? (
        reading.loading ? (
          <span className="inline-block w-4 text-center">…</span>
        ) : (
          <AiAnswerIcon name="stop" />
        )
      ) : (
        <AiAnswerIcon name="speaker" />
      )}
    </button>
  );
}

/** Under an answer to a quick language question: the language trainer, for that language if one was named. */
export function LanguageHelpLink({ language, onOpen }: { language: string | null; onOpen: () => void }) {
  const { t, locale } = useI18n();
  return (
    <button
      type="button"
      className="mt-1 text-xs font-medium text-brand-700 underline hover:no-underline dark:text-brand-100"
      onClick={onOpen}
      data-testid="mentor-language-help"
    >
      {language
        ? t("mentor.languageHelp.practiseLanguage", { language: languageName(locale, language) })
        : t("mentor.languageHelp.practise")}
    </button>
  );
}

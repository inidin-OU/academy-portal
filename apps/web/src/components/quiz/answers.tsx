"use client";
/**
 * The answers of a choice, true/false or listening question in the course design (ADR 0594): cards, tiles side by
 * side or a plain list as the design says (`--course-answer-*`), each with its letter; answers with pictures as
 * picture tiles; true/false as two large tiles. The real radio buttons and checkboxes stay (hidden, keyboard and
 * screen readers use them); after grading, the right and the wrong answer are marked with a sign and words, not by
 * colour alone.
 */
import type { PublicQuestion } from "@academy/contracts";
import { ProxiedImage } from "@/components/signed-in-media";
import { API_URL } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";
import { InlineText } from "./inline-text";

/** How a question was graded: right or wrong, the right answers and the explanation. */
export interface Feedback {
  correct: boolean;
  correctOptionIds: string[];
  explanation: string;
}

const LETTERS = "ABCDEFGH";

/** The look of one answer: its frame and its letter's disc, by whether it is chosen and how it was graded. */
function tones(checked: boolean, feedback: Feedback | undefined, right: boolean) {
  if (!feedback)
    return checked
      ? { frame: "border-brand-500 bg-course-soft", disc: "bg-brand-600 text-white" }
      : { frame: "border-course-line hover:border-brand-300", disc: "bg-course-soft text-course-text-soft" };
  if (right) return { frame: "border-emerald-600 bg-emerald-50", disc: "bg-emerald-700 text-white" };
  if (checked)
    return { frame: "border-course-danger bg-course-danger-soft", disc: "bg-course-danger text-course-on-danger" };
  return { frame: "border-course-line opacity-70", disc: "bg-course-soft text-course-text-soft" };
}

/** How the answers stand: two large tiles (true/false), picture tiles, or as the design says. */
function gridOf(twoTiles: boolean, pictures: boolean) {
  if (twoTiles) return "grid-cols-2 gap-3";
  if (pictures) return "grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-3";
  return "grid-cols-(--course-answer-columns) gap-(--course-answer-gap)";
}

/** The sign in an answer's disc: ✓ for the right answer, ✗ for a wrong choice, else its letter. */
function markOf(i: number, feedback: Feedback | undefined, right: boolean, checked: boolean) {
  if (feedback && right) return "✓";
  if (feedback && checked) return "✗";
  return LETTERS[i] ?? "";
}

/** One answer: the hidden input, its picture, its letter and words, and after grading its mark. */
function Answer({
  question,
  option: o,
  index,
  selected,
  onChange,
  feedback,
  pictures,
  twoTiles,
}: {
  question: PublicQuestion;
  option: PublicQuestion["options"][number];
  index: number;
  selected: string[];
  onChange: (ids: string[]) => void;
  feedback: Feedback | undefined;
  pictures: boolean;
  twoTiles: boolean;
}) {
  const { t } = useI18n();
  const checked = selected.includes(o.id);
  const right = feedback?.correctOptionIds.includes(o.id) ?? false;
  const tone = tones(checked, feedback, right);
  const choose = (on: boolean) =>
    onChange(question.multiple ? (on ? [...selected, o.id] : selected.filter((id) => id !== o.id)) : [o.id]);
  return (
    <label
      className={`relative flex cursor-pointer gap-3 border-2 bg-course-surface p-3 text-sm text-course-text transition-colors has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-brand-500 has-[input:disabled]:cursor-default ${
        pictures ? "flex-col rounded-course" : "items-center rounded-(--course-answer-radius)"
      } ${twoTiles ? "min-h-20 justify-center text-base font-semibold" : ""} ${tone.frame}`}
    >
      <input
        type={question.multiple ? "checkbox" : "radio"}
        name={question.id}
        checked={checked}
        disabled={feedback !== undefined}
        className="sr-only"
        onChange={(e) => choose(e.target.checked)}
      />
      {o.picture && (
        <ProxiedImage
          src={`${API_URL}${o.picture.url}`}
          alt={o.picture.alt}
          className="aspect-[4/3] w-full rounded-lg object-cover"
        />
      )}
      <span className={`flex min-w-0 items-center gap-3 ${twoTiles ? "justify-center" : ""}`}>
        {!twoTiles && (
          <span
            aria-hidden
            className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${tone.disc}`}
          >
            {markOf(index, feedback, right, checked)}
          </span>
        )}
        <span className="min-w-0 break-words">
          <InlineText text={o.text} />
        </span>
        {twoTiles && feedback && (right || checked) && <span aria-hidden>{right ? "✓" : "✗"}</span>}
      </span>
      {feedback && right && <span className="sr-only">{t("courseDesign.quiz.rightAnswer")}</span>}
      {feedback && checked && !right && <span className="sr-only">{t("courseDesign.quiz.wrongChoice")}</span>}
    </label>
  );
}

/** The answers to choose from; `onChange` gets the chosen answers' ids. */
export function ChoiceAnswers({
  question,
  selected,
  onChange,
  feedback,
}: {
  question: PublicQuestion;
  selected: string[];
  onChange: (ids: string[]) => void;
  feedback?: Feedback | undefined;
}) {
  const pictures = question.options.some((o) => o.picture);
  const twoTiles = question.type === "truefalse" && !pictures;
  return (
    <div className={`grid ${gridOf(twoTiles, pictures)}`}>
      {question.options.map((o, i) => (
        <Answer key={o.id} {...{ question, option: o, index: i, selected, onChange, feedback, pictures, twoTiles }} />
      ))}
    </div>
  );
}

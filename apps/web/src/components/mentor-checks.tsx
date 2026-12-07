"use client";

import type { CalcGap, CalcNote, MentorCalculation, MentorMessage } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

/**
 * Under an answer from the knowledge (ADR 0542): how the system calculated, on request, and which figures
 * of the answer it found in no source. The answer itself already carries the results and, where something
 * was missing, says so.
 */
export function AnswerChecks({ message }: { message: MentorMessage }) {
  const calculations = message.calculations ?? [];
  const figures = message.figuresChecked ?? [];
  if (!calculations.length && !figures.length) return null;
  return (
    <>
      {calculations.length > 0 && <Calculations calculations={calculations} />}
      {figures.length > 0 && <FiguresNote figures={figures.map((f) => f.figure)} />}
    </>
  );
}

function Calculations({ calculations }: { calculations: MentorCalculation[] }) {
  const { t } = useI18n();
  return (
    <details className="mt-1.5 text-xs text-slate-600 dark:text-slate-400" data-testid="answer-calculations">
      <summary className="cursor-pointer select-none">{t("mentor.calc.show")}</summary>
      <ul className="mt-1 space-y-1">
        {calculations.map((c, i) => (
          <li key={i}>
            <code className="break-all rounded bg-slate-100 px-1 dark:bg-slate-800">{c.expression}</code>
            {" → "}
            {c.result ?? (
              <span className="text-amber-800 dark:text-amber-300">
                {t(`mentor.calc.gaps.${c.gap as CalcGap}`, { value: c.gapValue ?? "" })}
              </span>
            )}
            {c.zone && <span> · {t("mentor.calc.zone", { zone: c.zone })}</span>}
            {c.notes
              .filter((n): n is Exclude<CalcNote, "today_of_person"> => n !== "today_of_person")
              .map((n) => (
                <span key={n}> · {t(`mentor.calc.notes.${n}`)}</span>
              ))}
          </li>
        ))}
      </ul>
    </details>
  );
}

function FiguresNote({ figures }: { figures: string[] }) {
  const { t } = useI18n();
  return (
    <p className="mt-1.5 text-xs text-amber-800 dark:text-amber-300" role="note" data-testid="figures-note">
      {t("mentor.calc.figures", { figures: figures.join(", ") })}
    </p>
  );
}

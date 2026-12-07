// The plan wizard's parts as plain render functions: its heading, the row of steps, the dates, content and
// recording steps, and the submit button's label.
import Link from "next/link";
import type { ComponentProps, Dispatch, SetStateAction } from "react";
import { recordingModes, type LiveSession, type RecordingMode } from "@academy/contracts";
import type { useI18n } from "@/lib/i18n";
import { RecordingTerms, SessionFields, type SessionFormValue } from "../live-events";
import { LibraryBrowser, type MaterialRef } from "../live-materials";
import { SeriesFields, type SeriesValue } from "../live-series";

/** Content picked for the session, with what the list shows of it. */
export type Picked = MaterialRef & { title: string; meta: string };

/** A planned session to change: its fields, co-presenters and prepared content. */
export interface PlanEdit {
  session: LiveSession;
  presenterIds: string[];
  materials: Picked[];
}

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];
/** The session's fields as every step passes them (each step names its own parts). */
export type Fields = Omit<ComponentProps<typeof SessionFields>, "parts">;

/** The back link and the title: planning a session, or changing one. */
export function headingElement(t: T, edit: PlanEdit | undefined) {
  return (
    <div>
      <Link
        href={edit ? `/live/${edit.session.id}/details` : "/live"}
        className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white"
      >
        ← {edit ? t("live.details.back") : t("live.back")}
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">
        {edit ? t("live.wizard.editTitle", { title: edit.session.title }) : t("live.wizard.title")}
      </h1>
    </div>
  );
}

/** The wizard's steps, in order. */
export const STEPS = ["details", "dates", "content", "recording", "audience"] as const;
/** One step of the wizard. */
export type Step = (typeof STEPS)[number];

/** Where the wizard stands: the step shown, how far it got, and how to go to one. */
export interface StepsAt {
  step: Step;
  reached: number;
  go: (to: number) => void;
}

/** The row of steps: the one shown, those already open, and those still closed. */
export function stepsElement(t: T, { step, reached, go }: StepsAt) {
  return (
    <ol className="grid grid-cols-5 gap-2" aria-label={t("live.wizard.steps")}>
      {STEPS.map((s, i) => {
        const current = s === step;
        const open = i <= reached;
        return (
          <li key={s}>
            <button
              type="button"
              disabled={!open}
              onClick={() => go(i)}
              aria-current={current ? "step" : undefined}
              className={`flex w-full flex-col items-start gap-1 rounded-xl border px-3 py-2 text-left text-xs transition ${
                current
                  ? "border-teal-500 bg-teal-50 text-teal-900"
                  : open
                    ? "border-slate-200 bg-white hover:border-teal-400"
                    : "border-slate-200 bg-slate-50 text-slate-400"
              }`}
            >
              <span
                className={`flex size-6 items-center justify-center rounded-full text-[11px] font-bold ${current ? "bg-teal-500 text-white" : i < reached || (open && !current) ? "bg-[#1a3865] text-white" : "bg-slate-200"}`}
              >
                {i + 1}
              </span>
              <span className="font-medium max-sm:hidden">{t(`live.wizard.stepNames.${s}`)}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** What the dates step works with. */
export interface DatesOf {
  fields: Fields;
  edit: PlanEdit | undefined;
  form: SessionFormValue;
  series: SeriesValue;
  setSeries: Dispatch<SetStateAction<SeriesValue>>;
}

/** The dates step: when, and either the series' dates or (changing one date of a series) which one this is. */
export function datesElement(t: T, { fields, edit, form, series, setSeries }: DatesOf) {
  return (
    <>
      <SessionFields {...fields} parts={["when"]} />
      {edit ? (
        edit.session.series && (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
            {t("live.wizard.editSeriesDate", {
              index: edit.session.series.index,
              count: edit.session.series.count,
            })}
          </p>
        )
      ) : (
        <SeriesFields start={form.start} value={series} onChange={setSeries} />
      )}
    </>
  );
}

/** What the content step works with. */
export interface ContentOf {
  token: string;
  form: SessionFormValue;
  materials: Picked[];
  setMaterials: Dispatch<SetStateAction<Picked[]>>;
}

/** The content step: what will be shown, in order, and the library to add more from. */
export function contentElement(t: T, { token, form, materials, setMaterials }: ContentOf) {
  return (
    <>
      {form.courseId && (
        <p className="rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-900">{t("live.wizard.courseContent")}</p>
      )}
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {materials.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">{t("live.materials.empty")}</li>}
        {materials.map((m, i) => (
          <li key={`${m.kind}:${m.id}`} className="flex items-center gap-2 px-3 py-2 text-sm">
            <span className="w-5 text-xs text-slate-400 tabular-nums">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{m.title}</span>
              {m.meta && <span className="text-xs text-slate-500">{m.meta}</span>}
            </span>
            <button
              type="button"
              onClick={() => setMaterials((xs) => xs.filter((x) => x !== m))}
              aria-label={t("live.materials.remove", { title: m.title })}
              className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      <div className="rounded-lg border border-slate-200 p-3">
        <LibraryBrowser
          token={token}
          courseId={form.courseId || null}
          action={t("live.materials.addOne")}
          taken={new Set(materials.map((m) => `${m.kind}:${m.id}`))}
          onPick={async (ref, title, meta) => setMaterials((xs) => [...xs, { ...ref, title, meta }])}
        />
      </div>
    </>
  );
}

/** The recording step of a session in person: its place. */
export function inPersonElement(t: T, form: SessionFormValue) {
  return (
    <p>
      {t("live.attendance.in_person")} · {form.location}
    </p>
  );
}

/** The recording step of an online session: how it is recorded, and on which terms. */
export function recordingElement(
  t: T,
  { form, setForm }: { form: SessionFormValue; setForm: Dispatch<SetStateAction<SessionFormValue>> },
) {
  return (
    <fieldset className="space-y-2">
      <legend className="sr-only">{t("live.schedule.recording")}</legend>
      {recordingModes.map((m: RecordingMode) => (
        <label
          key={m}
          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${form.recordingMode === m ? "border-teal-500 bg-teal-50" : "border-slate-200 hover:border-teal-400"}`}
        >
          <input
            type="radio"
            name="recording"
            checked={form.recordingMode === m}
            onChange={() => setForm({ ...form, recordingMode: m })}
            className="mt-1"
          />
          <span>
            <span className="block font-medium">{t(`live.schedule.recordingModes.${m}`)}</span>
            <span className="text-sm text-slate-500">{t(`live.wizard.recordingHints.${m}`)}</span>
          </span>
        </label>
      ))}
      <p className="text-xs text-slate-500">
        {t(form.courseId ? "live.schedule.recordingHintCourse" : "live.schedule.recordingHint")}
      </p>
      {form.recordingMode !== "off" && <RecordingTerms value={form} set={(patch) => setForm({ ...form, ...patch })} />}
    </fieldset>
  );
}

/** What the submit button says. */
export interface SubmitOf {
  last: boolean;
  busy: boolean;
  edit: PlanEdit | undefined;
  series: SeriesValue;
  starts: unknown[];
}

/** The submit button's label: next, loading, save, plan the session or plan the series. */
export function submitLabel(t: T, { last, busy, edit, series, starts }: SubmitOf) {
  return !last
    ? t("live.wizard.next")
    : busy
      ? t("common.loading")
      : edit
        ? t("live.wizard.save")
        : series.repeat === "once"
          ? t("live.schedule.submit")
          : t("live.wizard.submitSeries", { count: starts.length });
}

"use client";

// The plan wizard for live sessions: five steps to plan a session or a series, or to change a planned one.
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText } from "./ui";
import { SessionFields, emptySessionForm, priceCents, sessionBody, sessionForm } from "./live-events";
import { emptySeries, seriesStarts } from "./live-series";
import { useInternalAudience, useMayPrice } from "@/lib/organisation-audience";
import {
  contentElement,
  datesElement,
  headingElement,
  inPersonElement,
  recordingElement,
  stepsElement,
  submitLabel,
  STEPS,
  type Picked,
  type PlanEdit,
  type Step,
} from "./live-plan-wizard/steps";

export type { Picked, PlanEdit } from "./live-plan-wizard/steps";

/** What a step asks; an internal organisation's participation step names no price (ADR 0485). */
function StepHint({ step }: { step: (typeof STEPS)[number] }) {
  const { t } = useI18n();
  const internal = useInternalAudience();
  const key: MessageKey =
    step === "audience" && internal ? "live.wizard.stepHints.audienceInternal" : `live.wizard.stepHints.${step}`;
  return <p className="mt-1 text-sm text-slate-500">{t(key)}</p>;
}
/** The form as the wizard opens: the session being changed, or a new one an hour from now in the viewer's zone. */
const firstForm = (edit: PlanEdit | undefined, zone: string) =>
  edit ? sessionForm(edit.session, edit.presenterIds, zone) : emptySessionForm(zone);

/**
 * Planning a session in five steps: what it is, when (one date or a series), what will be
 * shown, whether it is recorded, and who takes part. With `edit`, the same steps change a
 * planned session (one date: a series' other dates stay as they are).
 */
export function PlanWizard({ edit }: { edit?: PlanEdit }) {
  const { session } = useAuth();
  const { t, zone } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [step, setStep] = useState<Step>("details");
  // Changing: every step is open from the start.
  const [reached, setReached] = useState(edit ? STEPS.length - 1 : 0);
  const [form, setForm] = useState(() => firstForm(edit, zone));
  const [series, setSeries] = useState(emptySeries);
  const [materials, setMaterials] = useState<Picked[]>(edit?.materials ?? []);
  const [uploads, setUploads] = useState(edit?.session.participantUploads ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // No prices for an internal organisation (ADR 0485): none sent, none asked for.
  const canPrice = useMayPrice();

  if (!session) return null;
  if (!can(session.user, "teach")) return <p className="text-sm text-slate-500">{t("live.wizard.trainersOnly")}</p>;
  const index = STEPS.indexOf(step);
  const starts = seriesStarts(form.start, series, zone);

  /** What keeps a step from being left forward. */
  const problem = (s: Step): string | null => {
    if (s === "details" && form.kind === "in_person" && !form.location.trim()) return t("errors.location_required");
    if (s === "details" && form.title.trim().length < 2) return t("live.wizard.needTitle");
    if (s === "dates" && !starts.length) return t("live.wizard.needStart");
    if (s === "dates" && series.repeat !== "once" && starts.length < 2) return t("live.series.tooFew");
    if (s === "audience" && canPrice) {
      const cents = priceCents(form.price);
      if (cents !== null && !(cents >= 50)) return t("live.schedule.priceTooLow");
    }
    return null;
  };
  const go = (to: number) => {
    if (to > index) {
      for (const s of STEPS.slice(0, to)) {
        const p = problem(s);
        if (p) {
          setStep(s);
          return setError(p);
        }
      }
    }
    setError(null);
    setStep(STEPS[to]!);
    setReached((r) => Math.max(r, to));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    if (index < STEPS.length - 1) return go(index + 1);
    for (const s of STEPS) {
      const p = problem(s);
      if (p) {
        setStep(s);
        return setError(p);
      }
    }
    setBusy(true);
    setError(null);
    try {
      if (edit) {
        const id = edit.session.id;
        await api.updateLiveSession(session.token, id, {
          ...sessionBody(form, canPrice, zone),
          courseId: form.courseId || null,
          participantUploads: uploads,
        });
        await api.live(session.token, id).setMaterials({ items: materials.map(({ kind, id }) => ({ kind, id })) });
        return router.push(`/live/${id}/details`);
      }
      const body = { ...sessionBody(form, canPrice, zone), ...(form.courseId ? { courseId: form.courseId } : {}) };
      const created =
        series.repeat === "once"
          ? [(await api.createLiveSession(session.token, body)).session]
          : (await api.createLiveSeries(session.token, { ...body, starts })).sessions;
      // What the wizard collected beyond the session's own fields, on every date.
      for (const s of created) {
        const live = api.live(session.token, s.id);
        if (materials.length) await live.setMaterials({ items: materials.map(({ kind, id }) => ({ kind, id })) });
        if (uploads) await api.updateLiveSession(session.token, s.id, { participantUploads: true });
      }
      router.push(`/live/${created[0]!.id}/details`);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const fields = { token: session.token, value: form, onChange: setForm, selfId: session.user.id, canPrice };
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {headingElement(t, edit)}
      {stepsElement(t, { step, reached, go })}
      <form onSubmit={submit} noValidate>
        <Card className="space-y-4">
          <div>
            <p className="text-xs font-semibold tracking-wider text-teal-700 uppercase">
              {t("live.wizard.stepOf", { n: index + 1, count: STEPS.length })}
            </p>
            <h2 className="mt-1 text-lg font-semibold">{t(`live.wizard.stepNames.${step}`)}</h2>
            <StepHint step={step} />
          </div>
          {step === "details" && <SessionFields {...fields} parts={["details", "course"]} />}
          {step === "dates" && datesElement(t, { fields, edit, form, series, setSeries })}
          {step === "content" && contentElement(t, { token: session.token, form, materials, setMaterials })}
          {step === "recording" && form.kind === "in_person" && inPersonElement(t, form)}
          {step === "recording" && form.kind === "online" && recordingElement(t, { form, setForm })}
          {step === "audience" && (
            <>
              <SessionFields {...fields} parts={["audience", "presenters"]} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={uploads} onChange={(e) => setUploads(e.target.checked)} />
                {t("live.files.allowParticipants")}
              </label>
            </>
          )}
          <ErrorText error={error} />
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <Button type="button" variant="ghost" disabled={index === 0 || busy} onClick={() => go(index - 1)}>
              {t("live.wizard.previous")}
            </Button>
            <Button type="submit" disabled={busy}>
              {submitLabel(t, { last: index === STEPS.length - 1, busy, edit, series, starts })}
            </Button>
          </div>
        </Card>
      </form>
    </div>
  );
}

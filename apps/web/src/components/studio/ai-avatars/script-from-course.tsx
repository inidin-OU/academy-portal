"use client";

/** Scripts for the scenes, written from a course. */

import { useEffect, useState } from "react";
import { type CourseSummary, type CourseDetail, type PresentationSummary } from "@academy/contracts";
import { Button, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { SMALL } from "./common";

/** Drafts the spoken script from a lesson or a presentation with the Academy's AI. */
export function ScriptFromCourse({ scenes, onScript }: { scenes: number; onScript: (scripts: string[]) => void }) {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [presentations, setPresentations] = useState<PresentationSummary[]>([]);
  const [courseId, setCourseId] = useState("");
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [source, setSource] = useState("");
  const [minutes, setMinutes] = useState(2);
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.listCourses(session.token).then(
      (r) => setCourses(r.courses),
      () => {},
    );
    api.presentations(session.token).then(
      (r) => setPresentations(r.presentations),
      () => {},
    );
  }, [session]);
  useEffect(() => {
    setCourse(null);
    if (session && courseId)
      api.getCourse(session.token, courseId).then(
        (r) => setCourse(r.course),
        () => {},
      );
  }, [session, courseId]);

  async function draft() {
    if (!session || !source) return;
    setBusy(true);
    setError(null);
    try {
      const [kind, id] = source.split(":");
      const r = await api.aiScript(session.token, {
        ...(kind === "p" ? { presentationId: id } : { learningObjectId: id }),
        scenes,
        minutes,
        language: locale,
        instructions: instructions.trim(),
      });
      onScript(r.scenes.map((s) => s.script));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
      <p className="text-sm font-medium">{t("studio.ai.scriptTitle")}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label={t("studio.ai.scriptCourse")}>
          <Select
            value={courseId}
            onChange={(e) => {
              setCourseId(e.target.value);
              setSource("");
            }}
          >
            <option value="">{t("studio.ai.scriptPresentations")}</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("studio.ai.scriptSource")}>
          <Select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">{t("studio.ai.choose")}</option>
            {courseId
              ? course?.modules.flatMap((m) =>
                  m.learningObjects
                    .filter((lo) => lo.type === "reading" || lo.type === "video" || lo.type === "presentation")
                    .map((lo) => (
                      <option key={lo.id} value={`l:${lo.id}`}>
                        {m.title} · {lo.title}
                      </option>
                    )),
                )
              : presentations.map((p) => (
                  <option key={p.id} value={`p:${p.id}`}>
                    {p.title}
                  </option>
                ))}
          </Select>
        </Field>
        <Field label={t("studio.ai.scriptMinutes")}>
          <Input
            type="number"
            min={0.5}
            max={10}
            step={0.5}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value) || 2)}
          />
        </Field>
        <Field label={t("studio.ai.scriptInstructions")}>
          <Input
            value={instructions}
            maxLength={2000}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder={t("studio.ai.scriptInstructionsPlaceholder")}
          />
        </Field>
      </div>
      <Button
        type="button"
        variant="secondary"
        className={SMALL}
        disabled={busy || !source}
        onClick={() => void draft()}
      >
        {busy ? t("studio.ai.scriptBusy") : t("studio.ai.scriptGo")}
      </Button>
      <ErrorText error={error} />
    </div>
  );
}

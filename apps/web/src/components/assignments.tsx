"use client";
// Assignments: the learner's panel in the lesson room (on the course's card, ADR 0598), a graded answer, the editor.

import { AiFileBadge, AiUploadCheck } from "@/components/ai-upload";
import { useCallback, useEffect, useState } from "react";
import type { AssignmentContent, SubmissionView } from "@academy/contracts";
import { Badge, Button, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { CourseCard } from "@/components/course-look";
import { MarkdownEditor } from "@/components/markdown-editor";
import { Markdown } from "@/components/markdown";
import { api, apiUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const statusTone = { submitted: "amber", passed: "green", failed: "slate", returned: "amber" } as const;

/** What a learner handed in and how it was assessed; also shown in the grading window. */
export function SubmissionResult({ s, rubric }: { s: SubmissionView; rubric: AssignmentContent["rubric"] }) {
  const { t, dateTime } = useI18n();
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={statusTone[s.status]}>{t(`learn.assignment.status.${s.status}`)}</Badge>
        <span className="text-xs text-slate-500">
          {t("learn.assignment.attempt", { n: s.attempt })} · {dateTime(s.submittedAt)}
        </span>
        {s.points !== null && (
          <span className="text-xs">{t("learn.assignment.points", { points: s.points, max: s.maxPoints ?? 0 })}</span>
        )}
      </div>
      {s.text && <p className="whitespace-pre-line break-words">{s.text}</p>}
      {s.file && (
        <a href={apiUrl(s.file.url)} className="text-brand-600 hover:underline">
          {s.file.name}
          <AiFileBadge ai={s.file.aiGenerated} className="ml-2" />
        </a>
      )}
      {s.rubricScores && (
        <ul className="text-xs text-slate-600 dark:text-slate-400">
          {rubric.map((c) => (
            <li key={c.id}>
              {c.criterion}: {s.rubricScores![c.id] ?? 0} / {c.maxPoints}
            </li>
          ))}
        </ul>
      )}
      {s.feedback && <p className="whitespace-pre-line rounded bg-slate-50 p-2 dark:bg-slate-900">{s.feedback}</p>}
    </div>
  );
}

/** A learner's view of an assessed submission (ADR 0051): the task, handing in, and the results. */
export function AssignmentPanel({
  learningObjectId,
  content,
  onPassed,
}: {
  learningObjectId: string;
  content: AssignmentContent;
  onPassed: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [submissions, setSubmissions] = useState<SubmissionView[] | null>(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const token = session?.token;
  const load = useCallback(() => {
    if (!token) return;
    api.assignments.mine(token, learningObjectId).then(
      (r) => {
        setSubmissions(r.submissions);
        if (r.submissions[0]?.status === "passed") onPassed();
      },
      (e) => setError(errorText(e)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `onPassed` is only told about a load's result; a new callback from the parent must not reload, which would call it again and could loop.
  }, [token, learningObjectId, errorText]);
  useEffect(load, [load]);

  const latest = submissions?.[0];
  const canSubmit = !latest || latest.status === "returned" || latest.status === "failed";

  async function submit() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const fileToken = file
        ? (await api.assignments.upload(session.token, learningObjectId, file, ai)).fileToken
        : null;
      await api.assignments.submit(session.token, learningObjectId, { text, fileToken });
      setText("");
      setFile(null);
      setAi(false);
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CourseCard className="space-y-4">
      {content.instructions && (
        <Markdown mascot className="min-w-0 break-words">
          {content.instructions}
        </Markdown>
      )}
      {content.rubric.length > 0 && (
        <div className="text-sm">
          <p className="font-medium">{t("learn.assignment.rubric")}</p>
          <ul className="list-disc pl-5 text-course-text-soft">
            {content.rubric.map((c) => (
              <li key={c.id}>
                {c.criterion} ({t("learn.assignment.max", { n: c.maxPoints })})
              </li>
            ))}
          </ul>
        </div>
      )}
      {canSubmit && (
        <div className="space-y-3">
          {content.allowText && (
            <Field label={t("learn.assignment.yourAnswer")}>
              <Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          )}
          {content.allowFile && (
            <Field label={t("learn.assignment.file")}>
              <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              <AiUploadCheck checked={ai} onChange={setAi} disabled={busy} className="mt-2" />
            </Field>
          )}
          <Button disabled={busy || (!text.trim() && !file)} onClick={() => void submit()}>
            {busy ? t("learn.assignment.sending") : t("learn.assignment.submit")}
          </Button>
        </div>
      )}
      {latest?.status === "submitted" && <p className="text-sm text-course-muted">{t("learn.assignment.waiting")}</p>}
      {submissions?.map((s) => (
        <SubmissionResult key={s.id} s={s} rubric={content.rubric} />
      ))}
      <ErrorText error={error} />
    </CourseCard>
  );
}

/** Editor fields of an assignment item: task, what may be handed in, rubric and pass mark. */
export function AssignmentEditor({
  value,
  onChange,
}: {
  value: AssignmentContent;
  onChange: (v: AssignmentContent) => void;
}) {
  const { t } = useI18n();
  const set = (patch: Partial<AssignmentContent>) => onChange({ ...value, ...patch });
  return (
    <div className="space-y-3">
      <Field label={t("author.assignment.instructions")} hint={t("author.format.hint")}>
        <MarkdownEditor
          maxLength={20_000}
          value={value.instructions}
          onChange={(instructions) => set({ instructions })}
        />
      </Field>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={value.allowText} onChange={(e) => set({ allowText: e.target.checked })} />
          {t("author.assignment.allowText")}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={value.allowFile} onChange={(e) => set({ allowFile: e.target.checked })} />
          {t("author.assignment.allowFile")}
        </label>
      </div>
      <div className="space-y-2">
        <span className="text-sm font-medium">{t("author.assignment.rubric")}</span>
        {value.rubric.map((c, i) => (
          <div key={c.id} className="flex items-center gap-2">
            <Input
              value={c.criterion}
              placeholder={t("author.assignment.criterion")}
              onChange={(e) =>
                set({ rubric: value.rubric.map((x, j) => (j === i ? { ...x, criterion: e.target.value } : x)) })
              }
            />
            <Input
              type="number"
              min={0}
              className="w-24"
              value={c.maxPoints}
              aria-label={t("author.assignment.maxPoints")}
              onChange={(e) =>
                set({
                  rubric: value.rubric.map((x, j) =>
                    j === i ? { ...x, maxPoints: Math.max(0, Number(e.target.value) || 0) } : x,
                  ),
                })
              }
            />
            <Button
              type="button"
              variant="ghost"
              onClick={() => set({ rubric: value.rubric.filter((_, j) => j !== i) })}
            >
              ✕
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="ghost"
          onClick={() =>
            set({ rubric: [...value.rubric, { id: crypto.randomUUID().slice(0, 8), criterion: "", maxPoints: 10 }] })
          }
        >
          {t("author.assignment.addCriterion")}
        </Button>
      </div>
      {value.rubric.length > 0 && (
        <Field label={t("author.assignment.passPoints")} hint={t("author.assignment.passPointsHint")}>
          <Input
            type="number"
            min={0}
            className="w-28"
            value={value.passPoints ?? ""}
            onChange={(e) =>
              set({ passPoints: e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0) })
            }
          />
        </Field>
      )}
    </div>
  );
}

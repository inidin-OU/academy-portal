"use client";

import { useCallback, useEffect, useState } from "react";
import type { CourseDetail, CourseVersionDetail, CourseVersionView } from "@academy/contracts";
import { Badge, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { Fold } from "@/components/fold";
import { MoreText } from "@/components/more-text";
import { SummaryList, SummaryRow } from "@/components/summary-list";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";

function VersionContent({ token, courseId, number }: { token: string; courseId: string; number: number }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [detail, setDetail] = useState<CourseVersionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.courseVersion(token, courseId, number).then(
      (r) => setDetail(r.version),
      (e) => setError(errorText(e)),
    );
  }, [token, courseId, number, errorText]);
  if (error) return <ErrorText error={error} />;
  if (!detail) return null;
  return (
    <div className="text-sm">
      <p className="font-medium">{detail.snapshot.title}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        {detail.snapshot.modules.map((m) => (
          <li key={m.id}>
            {m.title}
            <ul className="list-disc pl-5 text-slate-600 dark:text-slate-400">
              {m.learningObjects.map((lo) => (
                <li key={lo.id}>
                  {lo.title} <span className="text-xs text-slate-500">({t(`common.types.${lo.type as "video"}`)})</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * The course's versions (ADR 0040), folded on the overview with the latest one in its summary line;
 * a version opens its content in a window. Publishing a changed course records a version: the
 * note and the new round sit in the window behind "Publish a new version" (`PublishVersionDialog`).
 */
export function CourseVersions({ token, course }: { token: string; course: CourseDetail }) {
  const { t, dateTime, date } = useI18n();
  const errorText = useErrorText();
  const [versions, setVersions] = useState<CourseVersionView[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.courseVersions(token, course.id).then(
      (r) => setVersions(r.versions),
      (e) => setError(errorText(e)),
    );
  }, [token, course.id, errorText]);
  // A new course object comes back after each publish, so the list follows it.
  useEffect(load, [load, course]);

  if (course.status !== "published" && !versions?.length) return null;
  const latest = versions?.[0];
  return (
    <Fold
      id="versions"
      title={t("author.editor.versionsTitle")}
      count={versions?.length}
      meta={
        latest
          ? t("author.versions.latest", { number: latest.number, date: date(latest.publishedAt) })
          : t("author.versions.none")
      }
    >
      <MoreText text={t("author.versions.intro")} className="max-w-2xl text-sm text-slate-500" />
      {versions && versions.length > 0 && (
        <SummaryList>
          {versions.map((v) => (
            <SummaryRow
              key={v.number}
              onOpen={() => setOpen(v.number)}
              title={v.changeNote || t("author.versions.version", { number: v.number })}
              meta={`${dateTime(v.publishedAt)}${v.publishedBy ? ` · ${v.publishedBy.name}` : ""}`}
              aside={
                <>
                  <Badge tone="brand">{t("author.versions.version", { number: v.number })}</Badge>
                  {v.retrain && <Badge tone="amber">{t("author.versions.retrained")}</Badge>}
                  {v.automatic && <Badge>{t("author.versions.automatic")}</Badge>}
                  {v.backfilled && <Badge>{t("author.versions.backfilled")}</Badge>}
                </>
              }
            />
          ))}
        </SummaryList>
      )}
      <ErrorText error={error} />
      <FormDialog
        open={open !== null}
        onClose={() => setOpen(null)}
        size="lg"
        title={open !== null ? t("author.versions.version", { number: open }) : ""}
      >
        {open !== null && <VersionContent token={token} courseId={course.id} number={open} />}
      </FormDialog>
    </Fold>
  );
}

/**
 * "Publish a new version" of a published course: what changed and whether everyone with a valid
 * required training trains again (then the days for the new round). A new round asks first.
 */
export function PublishVersionDialog({
  token,
  course,
  onClose,
  onPublished,
}: {
  token: string;
  course: CourseDetail;
  onClose: () => void;
  onPublished: (c: CourseDetail, notice: string) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [note, setNote] = useState("");
  const [retrain, setRetrain] = useState(false);
  const [days, setDays] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function publish() {
    if (retrain && !(await askConfirm(t("author.versions.retrainConfirm")))) return false;
    setError(null);
    try {
      const r = await api.publishCourse(token, course.id, {
        changeNote: note.trim(),
        retrain,
        retrainDueDays: days ? Number(days) : null,
      });
      onPublished(
        r.course,
        r.version === null
          ? t("author.versions.unchanged")
          : t("author.versions.published", { number: r.version, people: r.retrained }),
      );
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      testId="publish-version"
      title={t("author.versions.publish")}
      intro={t("author.versions.intro")}
      submitLabel={t("author.versions.publish")}
      onSubmit={publish}
      error={error}
      dirty={note.trim() !== "" || retrain}
    >
      <Field label={t("author.versions.changeNote")}>
        <Textarea
          rows={2}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("author.versions.changeNotePlaceholder")}
        />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={retrain} onChange={(e) => setRetrain(e.target.checked)} />
        {t("author.versions.retrain")}
      </label>
      {retrain && (
        <Field label={t("author.versions.retrainDays")} hint={t("author.versions.retrainDaysHint")}>
          <Input
            type="number"
            min={1}
            max={730}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className="w-32"
          />
        </Field>
      )}
    </FormDialog>
  );
}

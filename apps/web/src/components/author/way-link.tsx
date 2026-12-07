"use client";

import { useEffect, useState } from "react";
import type { CourseBranchWay, CourseDetail, CourseSummary } from "@academy/contracts";
import { FormDialog } from "@/components/form-dialog";
import { Badge, Button, Field, Select } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { anchorOf, anchorOptions } from "./branch-labels";

// Linked and copied deep dives and ways in the studio (ADR 0559 addendum).

const SMALL = "px-2 py-1 text-xs";

/**
 * The courses a way may show (published, without a price, not this one; the server checks the rest), or – to copy
 * into – every course of the organisation but this one.
 */
export function useLinkableCourses(token: string, courseId: string, forCopy = false): CourseSummary[] {
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  useEffect(() => {
    api.listCourses(token).then(
      (r) =>
        setCourses(
          r.courses.filter(
            (c) =>
              c.id !== courseId &&
              c.kind === "course" &&
              (forCopy || (c.status === "published" && c.priceCents === null)),
          ),
        ),
      () => setCourses([]),
    );
  }, [token, courseId, forCopy]);
  return courses;
}

/** In the new-way window: lessons of its own, or another course shown here. */
export function LinkChoice({ token, courseId }: { token: string; courseId: string }) {
  const { t } = useI18n();
  const courses = useLinkableCourses(token, courseId);
  return (
    <Field label={t("author.branches.linkSource")} hint={t("author.branches.linkHint")}>
      <Select name="linkedCourseId" defaultValue="">
        <option value="">{t("author.branches.ownLessons")}</option>
        {courses.map((c) => (
          <option key={c.id} value={c.id}>
            {t("author.branches.linkCourseOption", { title: c.title })}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/**
 * Under a deep dive or a way: which course it shows and on which version (with taking over a newer one, and a
 * warning when it may not be used now), and copying it into another course.
 */
export function WayExtras({
  course,
  way,
  token,
  run,
}: {
  course: CourseDetail;
  way: CourseBranchWay;
  token: string;
  run: (change: () => Promise<unknown>) => Promise<void>;
}) {
  const { t } = useI18n();
  const [copying, setCopying] = useState(false);
  const link = way.linked;
  const takeOver = async () => {
    const dry = await api.branches.updateLink(token, way.id, { dryRun: true });
    const message = t("author.branches.updateConfirm", {
      title: link!.title,
      n: link!.latestVersionNumber,
      learners: dry.learnersWithProgress,
      gained: dry.completionGained,
      lost: dry.completionLost,
    });
    if (await askConfirm(message)) await run(() => api.branches.updateLink(token, way.id, {}));
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      {link && (
        <span className="text-slate-600 dark:text-slate-300">
          {t("author.branches.linkedTo", { title: link.title, n: link.versionNumber })}
        </span>
      )}
      {link && !link.available && <Badge tone="red">{t("author.branches.linkUnavailable")}</Badge>}
      {way.classesOff ? <Badge tone="amber">{t("author.branches.classesOff", { count: way.classesOff })}</Badge> : null}
      {link?.available && link.latestVersionNumber > link.versionNumber && (
        <Button variant="secondary" className={SMALL} onClick={() => void run(takeOver)}>
          {t("author.branches.takeOver", { n: link.latestVersionNumber })}
        </Button>
      )}
      <Button variant="ghost" className={SMALL} onClick={() => setCopying(true)}>
        {t("author.branches.copyTo")}
      </Button>
      {copying && <CopyDialog course={course} way={way} token={token} onClose={() => setCopying(false)} />}
    </div>
  );
}

/** Copies a deep dive or way into another course: choose the course, then where it branches off there. */
function CopyDialog({
  course,
  way,
  token,
  onClose,
}: {
  course: CourseDetail;
  way: CourseBranchWay;
  token: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const courses = useLinkableCourses(token, course.id, true);
  const [target, setTarget] = useState<CourseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const choose = (id: string) => {
    setTarget(null);
    if (id)
      api.getCourse(token, id).then(
        (r) => setTarget(r.course),
        (e) => setError(errorText(e)),
      );
  };
  const save = async (data: FormData) => {
    setError(null);
    try {
      const anchor = anchorOf(String(data.get("anchor") ?? ""));
      const r = await api.branches.copyTo(token, way.id, {
        courseId: target!.id,
        anchorModuleId: anchor.moduleId,
        anchorLearningObjectId: anchor.learningObjectId,
      });
      setDone(t("author.branches.copyDone", { copied: r.copied, skipped: r.skipped.length }));
      return false;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };
  return (
    <FormDialog
      open
      onClose={onClose}
      title={t("author.branches.copyTitle", { title: way.title })}
      intro={done ?? t("author.branches.copyIntro")}
      onSubmit={save}
      submitDisabled={!target || target.modules.length === 0 || done !== null}
      error={error}
    >
      <Field label={t("author.branches.copyCourse")}>
        <Select defaultValue="" onChange={(e) => choose(e.target.value)}>
          <option value="">–</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </Select>
      </Field>
      {target && (
        <Field label={t("author.branches.anchor")} hint={t("author.branches.anchorHint")}>
          <Select name="anchor">
            {anchorOptions(target, t).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </FormDialog>
  );
}

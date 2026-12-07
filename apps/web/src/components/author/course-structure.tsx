"use client";

import { useState } from "react";
import type { CourseBranchPoint, CourseDetail, CourseModule, LearningObject, Skill } from "@academy/contracts";
import { Fold, Folds } from "@/components/fold";
import { Badge, Button } from "@/components/ui";
import { topicLabel } from "@/components/authoring";
import { askConfirm, askText } from "@/components/dialogs";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { BranchDialog, type BranchDialogState } from "./branch-dialog";
import { WayExtras } from "./way-link";
import { anchorLabel, branchesAt, minutesOf } from "./branch-labels";

const SMALL = "px-2 py-1 text-xs";

interface Freshness {
  alerts: { learningObjectId: string }[];
  revisions: { learningObjectId: string }[];
}

interface Props {
  course: CourseDetail;
  /** The signed-in person: changes need their token. */
  session: { token: string } | null;
  skills: Skill[];
  freshness: Freshness;
  onEdit: (lessonId: string) => void;
  onAdd: (moduleId: string) => void;
  onLessonDeleted: (lessonId: string) => void;
  onChanged: () => void;
  onError: (message: string | null) => void;
}

/**
 * The course's outline in the studio (Inhalt → Aufbau): the main path's modules, folded, numbered as learners
 * see them; under each the deep dives and choices that branch off it (ADR 0559), folded too.
 */
export function CourseStructure(props: Props) {
  const { course, freshness, onChanged, onError } = props;
  const token = props.session?.token ?? "";
  const { t } = useI18n();
  const errorText = useErrorText();
  const [dialog, setDialog] = useState<BranchDialogState | null>(null);
  const needsAttention = (id: string) =>
    freshness.alerts.some((a) => a.learningObjectId === id) ||
    freshness.revisions.some((r) => r.learningObjectId === id);

  /** Runs a change, then reloads; a refusal is shown above the outline. */
  const run = async (change: () => Promise<unknown>) => {
    onError(null);
    try {
      await change();
      onChanged();
    } catch (err) {
      onError(errorText(err));
    }
  };

  const rename = async (m: CourseModule) => {
    const title = (
      await askText(t("author.editor.moduleTitle"), m.title, {
        title: t("author.editor.rename"),
        confirm: t("common.save"),
      })
    )?.trim();
    if (title && title !== m.title) await run(() => api.updateModule(token, m.id, { title }));
  };

  const remove = async (m: CourseModule) => {
    if (await askConfirm(t("author.editor.deleteModuleConfirm", { title: m.title, count: m.learningObjects.length })))
      await run(() => api.deleteModule(token, m.id));
  };

  const removeLesson = async (lo: LearningObject) => {
    if (!(await askConfirm(t("author.editor.deleteItemConfirm", { title: lo.title })))) return;
    await run(async () => {
      await api.deleteLearningObject(token, lo.id);
      props.onLessonDeleted(lo.id);
    });
  };

  /** Moves a module on or off the main path, after saying whose completion that changes. */
  const convert = async (m: CourseModule, body: Parameters<typeof api.branches.convert>[2]) => {
    onError(null);
    try {
      const dry = await api.branches.convert(token, m.id, { ...body, dryRun: true });
      const message = t("author.branches.convertConfirm", {
        title: m.title,
        learners: dry.learnersWithProgress,
        gained: dry.completionGained,
        lost: dry.completionLost,
      });
      if (await askConfirm(message)) await run(() => api.branches.convert(token, m.id, body));
    } catch (err) {
      onError(errorText(err));
    }
  };

  const lessons = (m: CourseModule, number: string, withBranches: boolean) => (
    <LessonRows
      readOnly={"linked" in m && !!m.linked}
      module={m}
      number={number}
      skills={props.skills}
      freshness={freshness}
      onEdit={props.onEdit}
      onDelete={(lo) => void removeLesson(lo)}
      onBranch={
        withBranches
          ? (lo) =>
              setDialog({ mode: "create", kind: "deepening", anchor: { moduleId: m.id, learningObjectId: lo.id } })
          : undefined
      }
      after={
        withBranches
          ? (lo) => branchesAt(course, m.id, lo.id).map((p) => <Point key={p.id} point={p} {...pointProps} />)
          : undefined
      }
    />
  );

  const pointProps = { course, token, run, rename, remove, convert, lessons, setDialog, onAdd: props.onAdd };

  return (
    <>
      <Folds>
        {course.modules.map((m, index) => {
          const attention = m.learningObjects.filter((lo) => needsAttention(lo.id)).length;
          const branches = (course.branchPoints ?? []).filter((p) => p.anchor.moduleId === m.id).length;
          return (
            <Fold
              key={m.id}
              id={`module-${m.id}`}
              defaultOpen={index === 0 || attention > 0}
              title={`${index + 1}. ${m.title}`}
              meta={[
                t("author.editor.lessonCount", { count: m.learningObjects.length }),
                minutesOf(m) > 0 && t("common.minutes", { count: minutesOf(m) }),
                branches > 0 && t("author.branches.count", { count: branches }),
              ]
                .filter(Boolean)
                .join(" · ")}
              aside={
                attention > 0 ? (
                  <Badge tone="amber">{t("author.editor.needsAttention", { count: attention })}</Badge>
                ) : undefined
              }
            >
              <div className="flex flex-wrap gap-1">
                <Button variant="secondary" className={SMALL} onClick={() => props.onAdd(m.id)}>
                  + {t("author.editor.addItem")}
                </Button>
                <Button
                  variant="secondary"
                  className={SMALL}
                  onClick={() =>
                    setDialog({ mode: "create", kind: "deepening", anchor: { moduleId: m.id, learningObjectId: null } })
                  }
                >
                  + {t("author.branches.addDeepening")}
                </Button>
                <Button
                  variant="secondary"
                  className={SMALL}
                  onClick={() =>
                    setDialog({ mode: "create", kind: "choice", anchor: { moduleId: m.id, learningObjectId: null } })
                  }
                >
                  + {t("author.branches.addChoice")}
                </Button>
                <Button variant="ghost" className={SMALL} onClick={() => void rename(m)}>
                  {t("author.editor.rename")}
                </Button>
                {index > 0 && (
                  <Button
                    variant="ghost"
                    className={SMALL}
                    onClick={() => void convert(m, { to: "deepening", anchorModuleId: course.modules[index - 1]!.id })}
                  >
                    {t("author.branches.toDeepening")}
                  </Button>
                )}
                <Button variant="ghost" className={`${SMALL} text-red-600`} onClick={() => void remove(m)}>
                  {t("common.delete")}
                </Button>
              </div>
              {lessons(m, String(index + 1), true)}
              {branchesAt(course, m.id, null).map((p) => (
                <Point key={p.id} point={p} {...pointProps} />
              ))}
            </Fold>
          );
        })}
      </Folds>
      {dialog && (
        <BranchDialog
          course={course}
          token={token}
          state={dialog}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            onChanged();
          }}
        />
      )}
    </>
  );
}

interface PointProps {
  point: CourseBranchPoint;
  course: CourseDetail;
  token: string;
  run: (change: () => Promise<unknown>) => Promise<void>;
  rename: (m: CourseModule) => Promise<void>;
  remove: (m: CourseModule) => Promise<void>;
  convert: (m: CourseModule, body: Parameters<typeof api.branches.convert>[2]) => Promise<void>;
  lessons: (m: CourseModule, number: string, withBranches: boolean) => React.ReactNode;
  setDialog: (s: BranchDialogState) => void;
  onAdd: (moduleId: string) => void;
}

/**
 * A deep dive the course factory proposed (ADR 0559): taken over it stays, thrown away it goes to the trash with its
 * lessons; the course is published only once each is decided.
 */
function Proposal({
  point,
  token,
  run,
}: {
  point: CourseBranchPoint;
  token: string;
  run: (change: () => Promise<unknown>) => Promise<void>;
}) {
  const { t } = useI18n();
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
      <span className="min-w-0 flex-1 basis-48">{t("author.branches.proposedHint")}</span>
      <Button
        className={SMALL}
        onClick={() => void run(() => api.branches.update(token, point.id, { proposed: false }))}
      >
        {t("author.branches.takeProposal")}
      </Button>
      <Button
        variant="ghost"
        className={`${SMALL} text-red-600`}
        onClick={() =>
          void (async () => {
            if (await askConfirm(t("author.branches.discardConfirm")))
              await run(() => api.branches.remove(token, point.id));
          })()
        }
      >
        {t("author.branches.discardProposal")}
      </Button>
    </div>
  );
}

/** A deep dive or a choice under the module it branches off: folded, set apart, saying what it is and where it hangs. */
function Point({ point, course, token, run, rename, remove, convert, lessons, setDialog, onAdd }: PointProps) {
  const { t } = useI18n();
  const where = anchorLabel(course, point, t);
  const deep = point.kind === "deepening";
  const way = point.ways[0]!;
  const count = point.ways.reduce((n, w) => n + w.learningObjects.length, 0);
  const need = Math.min(point.minCount ?? 1, point.ways.length);
  return (
    <div className="ml-3 mt-2 border-l-4 border-violet-300 pl-3 dark:border-violet-700">
      <Fold
        tone="muted"
        id={`branch-${point.id}`}
        title={
          deep
            ? t("author.branches.deepeningTitle", { title: way.title })
            : t("author.branches.choiceTitle", { title: point.title || t("author.branches.untitledChoice") })
        }
        meta={[
          deep ? t("author.branches.voluntary") : t("author.branches.need", { need, of: point.ways.length }),
          where,
          t("author.editor.lessonCount", { count }),
        ].join(" · ")}
        aside={
          point.proposed ? (
            <Badge tone="amber">{t("author.branches.proposed")}</Badge>
          ) : deep && way.recommended ? (
            <Badge tone="brand">{t("author.branches.recommended")}</Badge>
          ) : undefined
        }
      >
        {point.proposed && <Proposal point={point} token={token} run={run} />}
        <div className="flex flex-wrap gap-1">
          {deep && !way.linked && (
            <Button variant="secondary" className={SMALL} onClick={() => onAdd(way.id)}>
              + {t("author.editor.addItem")}
            </Button>
          )}
          {!deep && (
            <Button variant="secondary" className={SMALL} onClick={() => setDialog({ mode: "way", point })}>
              + {t("author.branches.addWay")}
            </Button>
          )}
          <Button variant="ghost" className={SMALL} onClick={() => setDialog({ mode: "edit", point })}>
            {t("author.branches.edit")}
          </Button>
          {deep && !way.linked && (
            <Button variant="ghost" className={SMALL} onClick={() => void convert(way, { to: "main" })}>
              {t("author.branches.toMain")}
            </Button>
          )}
          <Button
            variant="ghost"
            className={`${SMALL} text-red-600`}
            onClick={() =>
              void (async () => {
                if (await askConfirm(t("author.branches.deleteConfirm", { count: point.ways.length })))
                  await run(() => api.branches.remove(token, point.id));
              })()
            }
          >
            {t("common.delete")}
          </Button>
        </div>
        {deep && way.teaser && <p className="mt-2 text-sm italic text-slate-600 dark:text-slate-300">{way.teaser}</p>}
        {deep && <WayExtras course={course} way={way} token={token} run={run} />}
        {deep
          ? lessons(way, "", false)
          : point.ways.map((w, i) => (
              <section
                key={w.id}
                className="mt-3 rounded-lg border border-slate-200 p-2 dark:border-slate-800"
                aria-label={w.title}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">
                    {t("author.branches.wayTitle", { n: i + 1, title: w.title })}
                  </h4>
                  <div className="flex flex-wrap gap-1">
                    {!w.linked && (
                      <Button variant="secondary" className={SMALL} onClick={() => onAdd(w.id)}>
                        + {t("author.editor.addItem")}
                      </Button>
                    )}
                    <Button variant="ghost" className={SMALL} onClick={() => void rename(w)}>
                      {t("author.editor.rename")}
                    </Button>
                    {!w.linked && (
                      <Button variant="ghost" className={SMALL} onClick={() => void convert(w, { to: "main" })}>
                        {t("author.branches.toMain")}
                      </Button>
                    )}
                    <Button variant="ghost" className={`${SMALL} text-red-600`} onClick={() => void remove(w)}>
                      {t("common.delete")}
                    </Button>
                  </div>
                </div>
                <WayExtras course={course} way={w} token={token} run={run} />
                {lessons(w, "", false)}
              </section>
            ))}
      </Fold>
    </div>
  );
}

/** A module's lessons, each with its kind, topics, notices and actions; branches may follow a lesson. */
function LessonRows({
  readOnly,
  module: m,
  number,
  skills,
  freshness,
  onEdit,
  onDelete,
  onBranch,
  after,
}: {
  /** Lessons of a linked course (ADR 0559 addendum): changed there, not here. */
  readOnly?: boolean;
  module: CourseModule;
  number: string;
  skills: Skill[];
  freshness: Freshness;
  onEdit: (id: string) => void;
  onDelete: (lo: LearningObject) => void;
  onBranch?: (lo: LearningObject) => void;
  after?: (lo: LearningObject) => React.ReactNode;
}) {
  const { t, maybe } = useI18n();
  if (m.learningObjects.length === 0)
    return <p className="mt-2 text-sm text-slate-500">{t("author.editor.noItems")}</p>;
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {m.learningObjects.map((lo, i) => {
        const alerts = freshness.alerts.filter((a) => a.learningObjectId === lo.id).length;
        const revision = freshness.revisions.some((r) => r.learningObjectId === lo.id);
        return (
          <li key={lo.id} className="py-2 text-sm">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
              <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                {number && <span className="tabular-nums text-xs text-slate-500">{`${number}.${i + 1}`}</span>}
                <Badge tone="brand">{maybe(`common.types.${lo.type}`) ?? lo.type}</Badge>
                {readOnly ? (
                  <span className="min-w-0 break-words">{lo.title}</span>
                ) : (
                  <button
                    type="button"
                    className="min-w-0 break-words text-left hover:text-brand-600 hover:underline"
                    onClick={() => onEdit(lo.id)}
                  >
                    {lo.title}
                  </button>
                )}
                {lo.skillTags.slice(0, 2).map((tag) => (
                  <Badge key={tag}>{topicLabel(tag, skills)}</Badge>
                ))}
                {lo.skillTags.length > 2 && <span className="text-xs text-slate-500">+{lo.skillTags.length - 2}</span>}
                {lo.type === "quiz" && Array.isArray(lo.content.questions) && (
                  <span className="text-xs text-slate-500">
                    {t("author.editor.questions", { count: lo.content.questions.length })}
                  </span>
                )}
                {alerts > 0 && <Badge tone="amber">{t("author.editor.sourcesChanged")}</Badge>}
                {revision && <Badge tone="amber">{t("author.editor.revisionReady")}</Badge>}
              </span>
              <span className="flex flex-wrap items-center gap-1 whitespace-nowrap text-slate-500 sm:shrink-0 sm:justify-end">
                {lo.durationSeconds > 0 &&
                  (lo.durationSeconds >= 60
                    ? t("common.minutes", { count: Math.round(lo.durationSeconds / 60) })
                    : t("author.editor.seconds", { count: lo.durationSeconds }))}
                {!readOnly && (
                  <Button variant="ghost" className={SMALL} onClick={() => onEdit(lo.id)}>
                    {t("common.edit")}
                  </Button>
                )}
                {onBranch && (
                  <Button variant="ghost" className={SMALL} onClick={() => onBranch(lo)}>
                    {t("author.branches.branchHere")}
                  </Button>
                )}
                {!readOnly && (
                  <Button variant="ghost" className={`${SMALL} text-red-600`} onClick={() => onDelete(lo)}>
                    {t("common.delete")}
                  </Button>
                )}
              </span>
            </div>
            {after?.(lo)}
          </li>
        );
      })}
    </ul>
  );
}

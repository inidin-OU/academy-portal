"use client";

import { useState } from "react";
import type { CourseBranchPoint, CourseDetail } from "@academy/contracts";
import { FormDialog } from "@/components/form-dialog";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { anchorOf, anchorOptions } from "./branch-labels";
import { LinkChoice } from "./way-link";

/** What the branch window does: add a deep dive or choice, change one, or add a way to a choice (ADR 0559). */
export type BranchDialogState =
  | { mode: "create"; kind: CourseBranchPoint["kind"]; anchor: CourseBranchPoint["anchor"] }
  | { mode: "edit"; point: CourseBranchPoint }
  | { mode: "way"; point: CourseBranchPoint };

const anchorValue = (a: CourseBranchPoint["anchor"]) => `${a.moduleId}:${a.learningObjectId ?? ""}`;
const text = (data: FormData, name: string) => String(data.get(name) ?? "").trim();
const kindOf = (s: BranchDialogState) => (s.mode === "create" ? s.kind : s.point.kind);

/** The deep dive's way as the form has it: name, invitation, mark. */
const wayOf = (data: FormData) => ({
  title: text(data, "title"),
  teaser: text(data, "teaser"),
  recommended: data.get("recommended") === "on",
  ...(text(data, "linkedCourseId") ? { linkedCourseId: text(data, "linkedCourseId") } : {}),
});

/** Saves what the window holds. */
async function submit(token: string, course: CourseDetail, state: BranchDialogState, data: FormData, ways: string[]) {
  if (state.mode === "way")
    return api.branches.addWay(token, state.point.id, {
      title: text(data, "title"),
      ...(text(data, "linkedCourseId") ? { linkedCourseId: text(data, "linkedCourseId") } : {}),
    });
  const deep = kindOf(state) === "deepening";
  const anchor = anchorOf(text(data, "anchor"));
  const at = { anchorModuleId: anchor.moduleId, anchorLearningObjectId: anchor.learningObjectId };
  const choice = { title: text(data, "title"), minCount: Number(text(data, "minCount") || 1) };
  if (state.mode === "create")
    return api.branches.add(token, course.id, {
      kind: state.kind,
      ...at,
      ...(deep
        ? { ways: [wayOf(data)] }
        : { ...choice, ways: ways.map((w) => ({ title: w.trim() })).filter((w) => w.title) }),
    });
  await api.branches.update(token, state.point.id, deep ? at : { ...at, ...choice });
  if (deep) {
    const { linkedCourseId: _, ...way } = wayOf(data);
    await api.updateModule(token, state.point.ways[0]!.id, way);
  }
}

export function BranchDialog({
  course,
  token,
  state,
  onClose,
  onSaved,
}: {
  course: CourseDetail;
  token: string;
  state: BranchDialogState;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const [ways, setWays] = useState(["", ""]);
  const deep = kindOf(state) === "deepening";

  const save = async (data: FormData) => {
    setError(null);
    try {
      await submit(token, course, state, data, ways);
      onSaved();
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };

  const titles = { way: "author.branches.newWay", edit: "author.branches.editTitle" } as const;
  const title =
    state.mode === "create"
      ? t(deep ? "author.branches.newDeepening" : "author.branches.newChoice")
      : t(titles[state.mode]);
  return (
    <FormDialog
      open
      onClose={onClose}
      title={title}
      intro={
        state.mode === "way" ? undefined : t(deep ? "author.branches.deepeningIntro" : "author.branches.choiceIntro")
      }
      onSubmit={save}
      error={error}
    >
      {state.mode === "way" ? (
        <>
          <Field label={t("author.branches.wayName")}>
            <Input name="title" required maxLength={200} />
          </Field>
          <LinkChoice token={token} courseId={course.id} />
        </>
      ) : (
        <BranchFields course={course} token={token} state={state} ways={ways} setWays={setWays} />
      )}
    </FormDialog>
  );
}

/** Where it branches off, its name, and what a deep dive or a choice adds. */
function BranchFields({
  course,
  token,
  state,
  ways,
  setWays,
}: {
  course: CourseDetail;
  token: string;
  state: Exclude<BranchDialogState, { mode: "way" }>;
  ways: string[];
  setWays: (ways: string[]) => void;
}) {
  const { t } = useI18n();
  const point = state.mode === "edit" ? state.point : null;
  const deep = kindOf(state) === "deepening";
  const way = point?.ways[0];
  return (
    <>
      <Field label={t("author.branches.anchor")} hint={t("author.branches.anchorHint")}>
        <Select
          name="anchor"
          defaultValue={anchorValue(point ? point.anchor : (state as { anchor: CourseBranchPoint["anchor"] }).anchor)}
        >
          {anchorOptions(course, t).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t(deep ? "author.branches.deepeningName" : "author.branches.choiceName")}>
        <Input name="title" required={deep} maxLength={200} defaultValue={(deep ? way?.title : point?.title) ?? ""} />
      </Field>
      {deep ? (
        <>
          <Field label={t("author.branches.teaser")} hint={t("author.branches.teaserHint")}>
            <Textarea name="teaser" maxLength={500} rows={2} defaultValue={way?.teaser ?? ""} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="recommended" defaultChecked={way?.recommended ?? false} />
            {t("author.branches.recommendedLabel")}
          </label>
          {!point && <LinkChoice token={token} courseId={course.id} />}
        </>
      ) : (
        <>
          <Field label={t("author.branches.minCount")} hint={t("author.branches.minCountHint")}>
            <Input
              name="minCount"
              type="number"
              min={1}
              max={20}
              defaultValue={point?.minCount ?? 1}
              className="w-24"
            />
          </Field>
          {!point && <WayNames ways={ways} setWays={setWays} />}
        </>
      )}
    </>
  );
}

/** The names of a new choice's ways: two at first, more on request (up to twelve). */
function WayNames({ ways, setWays }: { ways: string[]; setWays: (ways: string[]) => void }) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      {ways.map((w, i) => (
        <Field key={i} label={t("author.branches.wayN", { n: i + 1 })}>
          <Input
            value={w}
            required={i < 2}
            maxLength={200}
            onChange={(e) => setWays(ways.map((x, j) => (j === i ? e.target.value : x)))}
          />
        </Field>
      ))}
      {ways.length < 12 && (
        <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => setWays([...ways, ""])}>
          + {t("author.branches.addWay")}
        </Button>
      )}
    </div>
  );
}

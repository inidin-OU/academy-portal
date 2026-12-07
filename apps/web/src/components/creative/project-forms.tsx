"use client";

import { useState, type ReactNode } from "react";
import type {
  CreativeMember,
  CreativeProject,
  CreativeProjectInput,
  CreativeSubmission,
  CreativeTask,
  CreativeTaskInput,
  CreativeWorkMode,
  Kit,
} from "@academy/contracts";
import { FormDialog } from "@/components/form-dialog";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { fromZonedInput, toZonedInput, zoneName } from "@/lib/time-zone";
import { useErrorText } from "@/lib/use-error-text";

/**
 * The windows of a room's projects (create and edit in a window, not in the page):
 * a project, a task, and the reviewer's assessment of a submission. Each shows its own error and
 * closes once saved.
 */

/** The due inputs show and read the wall clock of the viewer's zone (ADR 0535 addendum Z6). */
export const localDate = (zone: string, iso: string | null) => toZonedInput(iso, zone);
export const isoDate = (zone: string, local: string) => fromZonedInput(local, zone);

/** Runs a save; an error stays in the window, which then stays open. */
function useSave() {
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const save = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };
  return { error, save };
}

/** A project's fields as the window starts with them: the project's, or empty for a new one. */
function projectFields(value: CreativeProject | undefined, defaultMode: CreativeWorkMode, zone: string) {
  return {
    title: value?.title ?? "",
    briefing: value?.briefing ?? "",
    due: localDate(zone, value?.dueAt ?? null),
    mode: value?.workMode ?? defaultMode,
    kit: value?.kitVersionId ?? "",
  };
}

/** New project or edit project. */
export function ProjectDialog({
  value,
  kits,
  defaultMode,
  onClose,
  save,
}: {
  value?: CreativeProject;
  kits: Kit[];
  defaultMode: CreativeWorkMode;
  onClose: () => void;
  save: (body: typeof CreativeProjectInput._output) => Promise<void>;
}) {
  const { t, zone } = useI18n();
  const { error, save: run } = useSave();
  const [start] = useState(() => projectFields(value, defaultMode, zone));
  const [title, setTitle] = useState(start.title);
  const [briefing, setBriefing] = useState(start.briefing);
  const [due, setDue] = useState(start.due);
  const [mode, setMode] = useState<CreativeWorkMode>(start.mode);
  const [kit, setKit] = useState(start.kit);
  const known = kits.some((k) => k.current.id === kit);
  const dirty = title !== start.title || briefing !== start.briefing || due !== start.due;
  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={t(value ? "creative.projects.edit" : "creative.projects.create")}
      error={error}
      dirty={dirty}
      submitLabel={t("creative.save")}
      submitDisabled={!title.trim()}
      onSubmit={() =>
        run(() => save({ title, briefing, dueAt: isoDate(zone, due), workMode: mode, kitVersionId: kit || null }))
      }
    >
      <Field label={t("creative.projects.name")}>
        <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={t("creative.projects.briefing")}>
        <Textarea maxLength={20000} value={briefing} onChange={(e) => setBriefing(e.target.value)} />
      </Field>
      <Field label={t("creative.projects.due")} hint={t("common.zoneOfInput", { zone: zoneName(zone) })}>
        <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
      </Field>
      <Field label={t("creative.modes.label")}>
        <Select value={mode} onChange={(e) => setMode(e.target.value as CreativeWorkMode)}>
          {(["open", "closed", "groups"] as const).map((m) => (
            <option key={m} value={m}>
              {t(`creative.modes.${m}`)}
            </option>
          ))}
        </Select>
      </Field>
      <p className="text-xs text-slate-500">
        {t(`creative.modes.${mode}Hint`)}
        {value && mode !== value.workMode ? " " + t("creative.modes.changeHint") : ""}
      </p>
      <Field label={t("creative.kits.forProject")}>
        <Select value={kit} onChange={(e) => setKit(e.target.value)}>
          <option value="">{t("creative.kits.none")}</option>
          {kit && !known && <option value={kit}>{t("creative.kits.keptVersion")}</option>}
          {kits.map((k) => (
            <option key={k.current.id} value={k.current.id}>
              {k.title} · {t("creative.kits.version", { n: k.current.number })}
            </option>
          ))}
        </Select>
      </Field>
    </FormDialog>
  );
}

/** New task or edit task; the reviewer is one of the room's owners or trainers. */
export function TaskDialog({
  value,
  members,
  onClose,
  save,
}: {
  value?: CreativeTask;
  members: CreativeMember[];
  onClose: () => void;
  save: (body: typeof CreativeTaskInput._output) => Promise<void>;
}) {
  const { t, zone } = useI18n();
  const { error, save: run } = useSave();
  const people = members.filter((m) => m.status === "active" && ["owner", "trainer"].includes(m.role));
  const [title, setTitle] = useState(value?.title ?? "");
  const [description, setDescription] = useState(value?.description ?? "");
  const [due, setDue] = useState(localDate(zone, value?.dueAt ?? null));
  const [reviewerId, setReviewer] = useState(value?.reviewerId ?? people.find((m) => m.me)?.id ?? people[0]?.id ?? "");
  const dirty = title !== (value?.title ?? "") || description !== (value?.description ?? "");
  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={t(value ? "creative.projects.editTask" : "creative.projects.addTask")}
      error={error}
      dirty={dirty}
      submitLabel={t("creative.save")}
      submitDisabled={!title.trim() || !reviewerId}
      onSubmit={() => run(() => save({ title, description, dueAt: isoDate(zone, due), reviewerId }))}
    >
      <Field label={t("creative.projects.taskName")}>
        <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={t("creative.projects.taskDescription")}>
        <Textarea maxLength={10000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label={t("creative.projects.due")} hint={t("common.zoneOfInput", { zone: zoneName(zone) })}>
        <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
      </Field>
      <Field label={t("creative.projects.reviewer")}>
        <Select required value={reviewerId} onChange={(e) => setReviewer(e.target.value)}>
          <option value="">{t("creative.projects.chooseReviewer")}</option>
          {people.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
      </Field>
    </FormDialog>
  );
}

/** The reviewer's assessment of one submission: accepted or revision requested, with feedback. */
export function ReviewDialog({
  submission: s,
  onClose,
  evaluate,
  children,
}: {
  submission: CreativeSubmission;
  onClose: () => void;
  evaluate: (decision: "accepted" | "revise", feedback: string) => Promise<void>;
  /** What was submitted, shown above the form. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const { error, save: run } = useSave();
  const [feedback, setFeedback] = useState(s.feedback);
  const [decision, setDecision] = useState<"accepted" | "revise">(s.status === "accepted" ? "accepted" : "revise");
  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={t("creative.projects.reviewSubmission")}
      intro={s.authorName ?? t("creative.artifacts.formerMember")}
      error={error}
      dirty={feedback !== s.feedback}
      submitLabel={t("creative.save")}
      submitDisabled={!feedback.trim()}
      onSubmit={() => run(() => evaluate(decision, feedback))}
    >
      {children}
      <Field label={t("creative.projects.decision")}>
        <Select value={decision} onChange={(e) => setDecision(e.target.value as typeof decision)}>
          <option value="revise">{t("creative.projects.status.revise")}</option>
          <option value="accepted">{t("creative.projects.status.accepted")}</option>
        </Select>
      </Field>
      <Field label={t("creative.projects.review")}>
        <Textarea required maxLength={10000} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

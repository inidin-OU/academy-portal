// The dialog in which a trainer sets or changes a class's lab task: its environment, starting files and checks.
"use client";

import { useEffect, useState } from "react";
import {
  labPlainProjectLanguages,
  labRunLanguage,
  labStarterFiles,
  labUnitTestLanguages,
  type EnvironmentView,
  type LabFiles,
  type LabIoTest,
  type LabProjectLanguage,
  type LabTask,
  type LabTaskReview,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { FormDialog } from "@/components/form-dialog";
import { IoTestsEditor } from "../lab-io-tests";
import { Button, Field, Input, Select, Textarea } from "../ui";
import { projectLanguageName } from "./names";
import { LabWorkbench } from "./workbench";
import { EnvironmentComposer, EnvironmentStatus } from "./environment-composer";
import { fromZonedInput, toZonedInput, zoneName } from "@/lib/time-zone";

const envLanguage = (env: EnvironmentView) =>
  (env.latest.resolution.devcontainer.customizations as { academy: { language: LabProjectLanguage } }).academy.language;

/**
 * The lab environment a task's copies run in (ADR 0198): the organisation's own and the templates,
 * its build state, and composing a new one. Choosing one sets the task's language.
 */
function TaskEnvironmentField({
  token,
  environmentId,
  files,
  onChoose,
}: {
  token: string;
  environmentId: string;
  /** The task's starting files: "Test the environment" starts from them (a workplace task's scenario). */
  files: LabFiles;
  onChoose: (id: string, language: LabProjectLanguage | null) => void;
}) {
  const { t } = useI18n();
  const [environments, setEnvironments] = useState<EnvironmentView[]>([]);
  const [templates, setTemplates] = useState<EnvironmentView[]>([]);
  const [composing, setComposing] = useState(false);
  useEffect(() => {
    api
      .orgLabEnvironments(token)
      .list()
      .then(
        (r) => {
          setEnvironments(r.environments);
          setTemplates(r.templates);
        },
        () => {},
      );
  }, [token]);
  const otherTemplates = templates.filter((x) => !environments.some((e) => e.id === x.id));
  const environment = [...environments, ...otherTemplates].find((e) => e.id === environmentId) ?? null;
  const choose = (id: string) => {
    const env = [...environments, ...otherTemplates].find((e) => e.id === id);
    onChoose(id, env ? envLanguage(env) : null);
  };
  return (
    <div className="space-y-2" data-testid="task-environment">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <Field label={t("lab.session.environmentChoice")} hint={t("lab.composer.taskHint")}>
            <Select value={environmentId} onChange={(e) => choose(e.target.value)}>
              <option value="">{t("lab.session.noEnvironment")}</option>
              {environments.length > 0 && (
                <optgroup label={t("lab.composer.own")}>
                  {environments.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title}
                    </option>
                  ))}
                </optgroup>
              )}
              {otherTemplates.length > 0 && (
                <optgroup label={t("lab.composer.templates")}>
                  {otherTemplates.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title}
                    </option>
                  ))}
                </optgroup>
              )}
            </Select>
          </Field>
        </div>
        {!composing && (
          <Button type="button" variant="secondary" onClick={() => setComposing(true)}>
            {t("lab.composer.compose")}
          </Button>
        )}
      </div>
      {environment && (
        <EnvironmentStatus
          token={token}
          environment={environment}
          files={files}
          onChanged={(env) => setEnvironments((list) => list.map((x) => (x.id === env.id ? env : x)))}
        />
      )}
      {composing && (
        <EnvironmentComposer
          token={token}
          templates={templates}
          onCancel={() => setComposing(false)}
          onSaved={(env) => {
            setEnvironments((list) => [env, ...list]);
            if (env.template) setTemplates((list) => [env, ...list]);
            setComposing(false);
            onChoose(env.id, envLanguage(env));
          }}
        />
      )}
    </div>
  );
}

/**
 * Review, due date and time limit, in one row. Without tests of their own (`fixed`: a web page, a
 * workplace lab) the trainer decides and there is no time limit per run.
 */
function TaskSettingsRow({
  fixed,
  review,
  onReview,
  due,
  onDue,
  seconds,
  onSeconds,
}: {
  fixed: boolean;
  review: LabTaskReview;
  onReview: (r: LabTaskReview) => void;
  due: string;
  onDue: (v: string) => void;
  seconds: string;
  onSeconds: (v: string) => void;
}) {
  const { t, zone } = useI18n();
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label={t("lab.tasks.fields.review")}>
        <Select
          value={fixed ? "trainer" : review}
          disabled={fixed}
          onChange={(e) => onReview(e.target.value as LabTaskReview)}
        >
          {(["trainer", "both", "auto"] as const).map((r) => (
            <option key={r} value={r}>
              {t(`lab.review.${r}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("lab.tasks.fields.due")} hint={t("common.zoneOfInput", { zone: zoneName(zone) })}>
        <Input type="datetime-local" value={due} onChange={(e) => onDue(e.target.value)} />
      </Field>
      {!fixed && (
        <Field label={t("author.item.labSeconds")}>
          <Input
            type="number"
            min={0.5}
            max={30}
            step={0.5}
            value={seconds}
            onChange={(e) => onSeconds(e.target.value)}
          />
        </Field>
      )}
    </div>
  );
}

/** A new task's values, or those of the task being changed. */
const NEW_TASK = {
  title: "",
  instructions: "",
  language: "python" as LabProjectLanguage,
  starter: {} as LabFiles,
  tests: "",
  ioTests: [] as LabIoTest[],
  timeoutMs: 5000,
  review: "trainer" as LabTaskReview,
  dueAt: null as string | null,
};

/** What the trainer writes into a task: its state, kept in one place for the window. */
function useTaskDraft(task: LabTask | null) {
  // The due field shows and reads the wall clock of the viewer's zone (ADR 0535 addendum Z6).
  const { zone } = useI18n();
  const init = { ...NEW_TASK, ...task };
  const [title, setTitle] = useState(init.title);
  const [instructions, setInstructions] = useState(init.instructions);
  const [language, setLanguage] = useState<LabProjectLanguage>(init.language);
  const [starter, setStarter] = useState<LabFiles>(() =>
    Object.keys(init.starter).length ? init.starter : labStarterFiles(init.language),
  );
  const [starterGeneration, setStarterGeneration] = useState(0);
  const [tests, setTests] = useState(init.tests);
  const [ioTests, setIoTests] = useState<LabIoTest[]>(init.ioTests);
  const [seconds, setSeconds] = useState(String(init.timeoutMs / 1000));
  const [review, setReview] = useState<LabTaskReview>(init.review);
  const [due, setDue] = useState(toZonedInput(init.dueAt, zone));
  // A lab environment (ADR 0198): the copies run in a session of it; its language is the task's.
  const [environmentId, setEnvironmentId] = useState(task?.environment?.environmentId ?? "");
  const web = language === "web";
  // A workplace lab (ADR 0549) is checked by its scenario's checks, not by tests or a time limit.
  const workplace = language === "workplace";
  const runs = labRunLanguage(language);
  const unit = !!runs && labUnitTestLanguages.includes(runs);

  function changeLanguage(next: LabProjectLanguage) {
    setLanguage(next);
    // New starting files for the new language, unless the trainer wrote their own.
    if (JSON.stringify(starter) === JSON.stringify(labStarterFiles(language))) {
      setStarter(labStarterFiles(next));
      setStarterGeneration((g) => g + 1);
    }
    if (next === "web" || next === "workplace") setReview("trainer");
  }
  const body = () => ({
    title: title.trim(),
    instructions,
    language,
    starter,
    tests: unit ? tests : "",
    ioTests: web || workplace ? [] : ioTests,
    timeoutMs: Math.round(Math.min(30, Math.max(0.5, Number(seconds) || 5)) * 1000),
    review: web || workplace ? ("trainer" as const) : review,
    dueAt: fromZonedInput(due, zone),
    environmentId: environmentId || null,
  });
  return {
    fields: { title, instructions, language, starter, starterGeneration, tests, ioTests, seconds, review, due },
    set: { setTitle, setInstructions, setStarter, setTests, setIoTests, setSeconds, setReview, setDue },
    environmentId,
    setEnvironmentId,
    changeLanguage,
    web,
    workplace,
    unit,
    body,
  };
}

/**
 * Setting or changing a coding task, in a large window above the class's task list (the
 * form no longer replaces the list). Errors show inside; saving closes it.
 */
export function TaskDialog({
  token,
  classId,
  task,
  onClose,
  onSaved,
}: {
  token: string;
  classId: string;
  task: LabTask | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const draft = useTaskDraft(task);
  const { fields: f, set, web, workplace, unit } = draft;
  // A workplace lab comes only with its environment, so it is shown as the kind of lab, not offered as a choice.
  const plain: readonly LabProjectLanguage[] = labPlainProjectLanguages;
  const languages = plain.includes(f.language) ? plain : [...plain, f.language];
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    try {
      const tasks = api.labTasks(token);
      if (task) await tasks.update(task.id, draft.body());
      else await tasks.create(classId, draft.body());
      onSaved();
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  return (
    <FormDialog
      open
      size="xl"
      onClose={onClose}
      title={task ? t("lab.tasks.editTitle") : t("lab.tasks.new")}
      onSubmit={save}
      submitLabel={t("lab.tasks.save")}
      submitDisabled={!f.title.trim()}
      error={error}
      dirty={dirty}
    >
      <div className="space-y-4" onInput={() => setDirty(true)}>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <Field label={t("lab.tasks.fields.title")}>
            <Input required maxLength={200} value={f.title} onChange={(e) => set.setTitle(e.target.value)} />
          </Field>
          <Field label={workplace ? t("lab.tasks.fields.kind") : t("lab.language")}>
            <Select
              value={f.language}
              disabled={!!draft.environmentId}
              onChange={(e) => draft.changeLanguage(e.target.value as LabProjectLanguage)}
            >
              {languages.map((l) => (
                <option key={l} value={l}>
                  {projectLanguageName(l, t)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <TaskEnvironmentField
          token={token}
          environmentId={draft.environmentId}
          files={f.starter}
          onChoose={(id, language) => {
            draft.setEnvironmentId(id);
            if (language) draft.changeLanguage(language);
          }}
        />
        <Field label={t("lab.tasks.fields.instructions")} hint={t("lab.tasks.fields.instructionsHint")}>
          <Textarea rows={5} value={f.instructions} onChange={(e) => set.setInstructions(e.target.value)} />
        </Field>
        <div className="space-y-1">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{t("lab.tasks.fields.starter")}</p>
          <p className="text-xs text-slate-500">{t("lab.tasks.fields.starterHint")}</p>
          <LabWorkbench
            key={f.starterGeneration}
            language={f.language}
            files={f.starter}
            onChange={set.setStarter}
            editorClassName="h-64"
          />
        </div>
        {unit && (
          <Field
            label={t("author.item.tests")}
            hint={f.language === "python" ? t("author.item.testsHintPython") : t("author.item.testsHintJavascript")}
          >
            <Textarea
              rows={5}
              value={f.tests}
              onChange={(e) => set.setTests(e.target.value)}
              className="font-mono"
              spellCheck={false}
            />
          </Field>
        )}
        {!web && !workplace && <IoTestsEditor value={f.ioTests} onChange={set.setIoTests} />}
        <TaskSettingsRow
          fixed={web || workplace}
          review={f.review}
          onReview={set.setReview}
          due={f.due}
          onDue={set.setDue}
          seconds={f.seconds}
          onSeconds={set.setSeconds}
        />
      </div>
    </FormDialog>
  );
}

// The lab workbench's parts as plain render functions: the phone's file drawer, the file tabs, the editor and the
// run controls (input, a PHP project's page request, the run and its output).
import type { Dispatch, ReactNode, SetStateAction } from "react";
import type * as Y from "yjs";
import type { Awareness } from "y-protocols/awareness";
import {
  labPhpDocroot,
  type LabFiles,
  type LabHttpRequest,
  type LabProjectLanguage,
  type LabRun,
} from "@academy/contracts";
import type { useI18n } from "@/lib/i18n";
import { CodeEditor } from "../collab/text-editor";
import { RunOutput } from "../lab-runner";
import { Button, ErrorText, Field, Input, Textarea } from "../ui";
import { editorLanguageOf } from "./workbench-language";

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];

/** The project's files as the tabs and the drawer list them, and what can be done with them. */
export interface FilesOf {
  names: string[];
  current: string;
  readOnly: boolean;
  entry: string;
  setActive: (name: string) => void;
  removeFile: (name: string) => void;
  addForm: (className: string) => ReactNode;
}

/** On a phone: the files in a drawer, to open, remove or add one. */
export function drawerElement(
  t: T,
  { names, current, readOnly, entry, setActive, removeFile, addForm }: FilesOf,
  setDrawer: (open: boolean) => void,
) {
  return (
    <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label={t("lab.files")}>
      <div className="absolute inset-0 bg-slate-900/30" onClick={() => setDrawer(false)} aria-hidden />
      <div className="absolute inset-y-0 left-0 flex w-80 max-w-[85vw] flex-col gap-3 overflow-y-auto bg-white p-4 shadow-2xl dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{t("lab.files")}</h2>
          <button
            type="button"
            onClick={() => setDrawer(false)}
            className="min-h-10 rounded px-3 text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {t("common.close")}
          </button>
        </div>
        <ul className="space-y-1">
          {names.map((name) => (
            <li key={name} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setActive(name);
                  setDrawer(false);
                }}
                className={`min-h-10 min-w-0 flex-1 truncate rounded-lg px-3 text-left font-mono text-xs ${name === current ? "bg-brand-600 text-white" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}
              >
                {name}
              </button>
              {!readOnly && name !== entry && (
                <button
                  type="button"
                  onClick={() => removeFile(name)}
                  className="min-h-10 min-w-10 rounded text-slate-400 hover:text-red-600"
                  aria-label={t("lab.removeFile", { name })}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
        {addForm("flex items-center gap-1")}
      </div>
    </div>
  );
}

/** From a tablet on: the files as tabs; the open one can be removed (not the program). */
export function tabsElement(t: T, { names, current, readOnly, entry, setActive, removeFile, addForm }: FilesOf) {
  return (
    <div className="hidden flex-wrap items-center gap-1 md:flex" role="tablist" aria-label={t("lab.files")}>
      {names.map((name) => (
        <span key={name} className="inline-flex items-center">
          <button
            type="button"
            role="tab"
            aria-selected={name === current}
            onClick={() => setActive(name)}
            className={`rounded-lg px-2.5 py-1 font-mono text-xs ${name === current ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"}`}
          >
            {name}
          </button>
          {!readOnly && name !== entry && name === current && (
            <button
              type="button"
              onClick={() => removeFile(name)}
              className="ml-0.5 px-1 text-xs text-slate-400 hover:text-red-600"
              aria-label={t("lab.removeFile", { name })}
            >
              ×
            </button>
          )}
        </span>
      ))}
      {addForm("ml-auto flex items-center gap-1")}
    </div>
  );
}

/** What the editor shows: the open file, alone or in the shared document, and where changes go. */
export interface PaneOf {
  current: string;
  collab: { map: Y.Map<Y.Text>; awareness: Awareness } | undefined;
  readOnly: boolean;
  files: LabFiles;
  onChange: ((files: LabFiles) => void) | undefined;
  editorClassName: string;
}

/** The editor of the open file, or that there are no files. */
export function paneElement(t: T, { current, collab, readOnly, files, onChange, editorClassName }: PaneOf) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {current ? (
        collab && collab.map.get(current) ? (
          <CodeEditor
            key={current}
            language={editorLanguageOf(current)}
            ytext={collab.map.get(current)}
            awareness={collab.awareness}
            readOnly={readOnly}
            label={t("lab.editorLabel", { name: current })}
            className={editorClassName}
          />
        ) : (
          <CodeEditor
            key={current + (readOnly ? ":ro" : "")}
            language={editorLanguageOf(current)}
            initial={files[current]}
            readOnly={readOnly}
            label={t("lab.editorLabel", { name: current })}
            className={editorClassName}
            onChange={(text) => onChange?.({ ...files, [current]: text })}
          />
        )
      ) : (
        <p className="p-4 text-sm text-slate-500">{t("lab.noFiles")}</p>
      )}
    </div>
  );
}

/** What the run controls work with. */
export interface RunsOf {
  language: LabProjectLanguage;
  files: LabFiles;
  stdin: string;
  setStdin: Dispatch<SetStateAction<string>>;
  page: string;
  setPage: Dispatch<SetStateAction<string>>;
  openPage: () => void;
  busy: boolean;
  error: string | null;
  start: (http?: LabHttpRequest[]) => Promise<void>;
  run: LabRun | null;
}

/** The program's input, a PHP project's page request, the run button and the run's output. */
export function runsElement(t: T, o: RunsOf) {
  const { language, files, stdin, setStdin, page, setPage, openPage, busy, error, start, run } = o;
  return (
    <>
      <details className="text-sm">
        <summary className="cursor-pointer text-slate-600 dark:text-slate-400">{t("learn.lab.stdin")}</summary>
        <div className="mt-2">
          <Field label={t("learn.lab.stdinLabel")} hint={t("learn.lab.stdinHint")}>
            <Textarea
              rows={3}
              value={stdin}
              onChange={(e) => setStdin(e.target.value)}
              className="font-mono"
              spellCheck={false}
            />
          </Field>
        </div>
      </details>
      {language === "php" && (
        <form
          className="space-y-1 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
          onSubmit={(e) => {
            e.preventDefault();
            openPage();
          }}
        >
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field label={t("lab.http.path")}>
                <Input
                  value={page}
                  onChange={(e) => setPage(e.target.value)}
                  className="font-mono"
                  spellCheck={false}
                  placeholder="/"
                />
              </Field>
            </div>
            <Button type="submit" variant="secondary" disabled={busy}>
              {t("lab.http.open")}
            </Button>
          </div>
          <p className="text-xs text-slate-500">
            {t("lab.http.hint", {
              folder: labPhpDocroot(files) === "public" ? "public/" : t("lab.http.projectFolder"),
            })}
          </p>
        </form>
      )}
      <ErrorText error={error} />
      <div className="flex justify-end">
        <Button type="button" disabled={busy} onClick={() => start()}>
          {busy ? t("learn.lab.running") : t("learn.lab.run")}
        </Button>
      </div>
      {run && <RunOutput run={run} />}
    </>
  );
}

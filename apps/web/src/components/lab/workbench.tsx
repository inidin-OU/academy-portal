"use client";

// The lab workbench: a project's files in tabs, an editor, and the program's run or a web project's preview.
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import * as Y from "yjs";
import type { Awareness } from "y-protocols/awareness";
import {
  LAB_FILE_NAME,
  LAB_MAX_FILES,
  labEntryFile,
  type LabFiles,
  type LabHttpRequest,
  type LabProjectLanguage,
  type LabRun,
} from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText, Input } from "../ui";
import { WebPreview } from "./web-preview";
import { drawerElement, paneElement, runsElement, tabsElement, type FilesOf } from "./workbench-parts";
import { askConfirm } from "@/components/dialogs";

export { editorLanguageOf } from "./workbench-language";

/** Starts a run of the files as they are and fetches its result until it is finished. */
export interface LabRunner {
  /** With page requests, a PHP project's web server answers them instead of the program running. */
  start: (stdin: string, http?: LabHttpRequest[]) => Promise<LabRun>;
  poll: (id: string) => Promise<LabRun>;
}

/** A shared project's files as plain text, following its document (shortly after each change). */
export function useYFiles(map: Y.Map<Y.Text> | undefined): LabFiles {
  const read = (): LabFiles =>
    map ? Object.fromEntries([...map.entries()].map(([name, text]) => [name, text.toString()])) : {};
  const [files, setFiles] = useState<LabFiles>(read);
  useEffect(() => {
    if (!map) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setFiles(read()), 250);
    };
    setFiles(read());
    map.observeDeep(update);
    return () => {
      map.unobserveDeep(update);
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read is rebuilt each render from map alone, which is listed
  }, [map]);
  return files;
}

/** The program first, then the others by name. */
export const orderedFiles = (language: LabProjectLanguage, files: LabFiles) =>
  Object.keys(files).sort((a, b) =>
    a === labEntryFile[language] ? -1 : b === labEntryFile[language] ? 1 : a.localeCompare(b),
  );

/**
 * The lab's working area: the project's files in tabs, an editor, and either the program's run
 * (sandbox) or, for a web project, a live preview with its console.
 */
export function LabWorkbench({
  language,
  files,
  onChange,
  readOnly = false,
  runner,
  editorClassName = "h-[55dvh] min-h-64 md:h-[26rem]",
  collab,
  extra,
}: {
  language: LabProjectLanguage;
  files: LabFiles;
  onChange?: (files: LabFiles) => void;
  readOnly?: boolean;
  runner?: LabRunner;
  editorClassName?: string;
  /** A shared project: its files are edited together in this document (ADR 0107). */
  collab?: { map: Y.Map<Y.Text>; awareness: Awareness };
  /** Shown under the run controls (e.g. the terminal). */
  extra?: ReactNode;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const shared = useYFiles(collab?.map);
  if (collab) files = shared;
  const names = orderedFiles(language, files);
  const [active, setActive] = useState(names[0] ?? labEntryFile[language]);
  const [newName, setNewName] = useState("");
  const [drawer, setDrawer] = useState(false);
  const [stdin, setStdin] = useState("");
  const [page, setPage] = useState("/");
  const [run, setRun] = useState<LabRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = files[active] !== undefined ? active : (names[0] ?? "");
  const entry = labEntryFile[language];

  const busy = run?.status === "queued" || run?.status === "running";
  useEffect(() => {
    if (!runner || !run || !busy) return;
    const timer = setInterval(() => {
      runner.poll(run.id).then(
        (r) => r.status !== run.status && setRun(r),
        () => {},
      );
    }, 1000);
    return () => clearInterval(timer);
  }, [runner, run, busy]);

  function addFile() {
    const name = newName.trim();
    setError(null);
    if (!LAB_FILE_NAME.test(name)) return setError(t("lab.fileNameInvalid"));
    if (files[name] !== undefined) return setError(t("lab.fileExists"));
    if (names.length >= LAB_MAX_FILES) return setError(t("lab.tooManyFiles", { count: LAB_MAX_FILES }));
    if (collab) collab.map.set(name, new Y.Text());
    else onChange?.({ ...files, [name]: "" });
    setActive(name);
    setNewName("");
  }

  async function removeFile(name: string) {
    if (!(await askConfirm(t("lab.removeFileConfirm", { name })))) return;
    const { [name]: _gone, ...rest } = files;
    if (collab) collab.map.delete(name);
    else onChange?.(rest);
    setActive(entry);
  }

  async function start(http?: LabHttpRequest[]) {
    if (!runner) return;
    setError(null);
    try {
      setRun(await runner.start(stdin, http));
    } catch (e) {
      setError(errorText(e));
    }
  }

  function openPage() {
    const path = page.trim().startsWith("/") ? page.trim() : `/${page.trim()}`;
    if (!/^\/[^\s#]*$/.test(path)) return setError(t("lab.http.pathInvalid"));
    void start([{ method: "GET", path }]);
  }

  // No form of its own: the workbench sits inside other forms (a class task's), which Enter must not send.
  const addForm = (className: string) =>
    !readOnly && (
      <div className={className}>
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            addFile();
          }}
          placeholder={t("lab.newFilePlaceholder")}
          className="h-8 min-w-0 flex-1 py-1 font-mono text-xs md:w-36 md:flex-none"
          aria-label={t("lab.newFile")}
        />
        <Button
          type="button"
          variant="secondary"
          className="px-2! py-1! text-xs"
          disabled={!newName.trim()}
          onClick={addFile}
        >
          {t("lab.addFile")}
        </Button>
      </div>
    );

  const filesOf: FilesOf = { names, current, readOnly, entry, setActive, removeFile, addForm };
  const editor = (
    <div className="min-w-0 space-y-2">
      {/* On a phone the files are in a drawer, so the editor keeps the width. */}
      <button
        type="button"
        onClick={() => setDrawer(true)}
        aria-expanded={drawer}
        className="flex min-h-10 w-full items-center gap-2 rounded-lg bg-slate-100 px-3 text-left text-sm md:hidden dark:bg-slate-800"
        data-testid="lab-files-drawer-open"
      >
        <span className="shrink-0 text-slate-500">{t("lab.filesCount", { count: names.length })}</span>
        <span className="truncate font-mono text-xs">{current}</span>
      </button>
      {drawer && createPortal(drawerElement(t, filesOf, setDrawer), document.body)}
      {tabsElement(t, filesOf)}
      {paneElement(t, { current, collab, readOnly, files, onChange, editorClassName })}
    </div>
  );

  if (language === "web") {
    return (
      <div className="space-y-2">
        <div className="grid gap-4 xl:grid-cols-2">
          {editor}
          <WebPreview files={files} className="min-h-[26rem]" />
        </div>
        <ErrorText error={error} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {editor}
      <p className="text-xs text-slate-500">{t("lab.entryHint", { file: entry })}</p>
      {runner && runsElement(t, { language, files, stdin, setStdin, page, setPage, openPage, busy, error, start, run })}
      {extra}
      {!runner && <ErrorText error={error} />}
    </div>
  );
}

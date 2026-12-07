"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import * as Y from "yjs";
import {
  LAB_COLLAB_FILES,
  type LabFiles,
  type LabHttpRequest,
  type LabProject,
  type LabProjectVersion,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { ApiRequestError } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { useCollab, usePeers } from "../collab/use-collab";
import { PresenceBar } from "../collab/presence";
import { Button, Card, ErrorText, Field, Input, Select } from "../ui";
import { LabTerminal } from "./terminal";
import { LabSessionArea } from "./session";
import { LabMilestones } from "./milestones";
import { LabProjectRecords } from "./project-records";
import { WorkplaceAiNotice } from "./workplace-ai-notice";
import { LabSessionGit } from "./session-git";
import { LabWorkbench, type LabRunner } from "./workbench";
import { askConfirm } from "@/components/dialogs";

/** Saves a while after the last change, so typing doesn't send every key. */
const SAVE_AFTER_MS = 1200;
/** A shared project's files reach the server shortly after a change (its document is saved in batches). */
const SHARED_SETTLE_MS = 600;
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface ProjectEditorHandle {
  /** Saves what isn't saved yet; resolves once the server has it. */
  flush: () => Promise<void>;
}

interface EditorProps {
  token: string;
  initial: LabProject;
  onReady?: (handle: ProjectEditorHandle) => void;
  showVersions?: boolean;
}

/**
 * A saved lab project. Alone, its files are saved by themselves shortly after each change; once
 * shared (ADR 0107), it is edited together live, with everyone's cursors.
 */
export function ProjectEditor(props: EditorProps) {
  const [project, setProject] = useState(props.initial);
  const flush = useRef<() => Promise<void>>(async () => {});
  const onReady = props.onReady;
  const ready = useCallback(
    (handle: ProjectEditorHandle) => {
      flush.current = handle.flush;
      onReady?.(handle);
    },
    [onReady],
  );
  const editor = project.collabDocId ? (
    <SharedProjectEditor key={project.collabDocId} {...props} initial={project} onReady={ready} />
  ) : (
    <OwnProjectEditor {...props} initial={project} onReady={ready} />
  );
  // Sharing is the owner's, in an organisation, and not for the copy of a class task.
  const canShare = project.role === "owner" && project.ownerId !== null && !project.taskId;
  return (
    <div className="space-y-4">
      {/* Before a workplace lab's session: what its AI agent is and what happens with what it gets (ADR 0550). */}
      {project.environment?.modelBridge && <WorkplaceAiNotice />}
      {editor}
      {/* The agent log of a workplace lab project (ADR 0550), and for its learner the stored checks (ADR 0557). */}
      {project.environment && project.role !== "viewer" && <LabProjectRecords token={props.token} project={project} />}
      {canShare && (
        <ShareCard token={props.token} project={project} beforeShare={() => flush.current()} onChange={setProject} />
      )}
    </div>
  );
}

/** Runs in the sandbox and the terminal: for people of an organisation, not for web pages. */
function useRunner(token: string, project: LabProject, beforeRun: () => Promise<void>): LabRunner | undefined {
  return useMemo(() => {
    if (project.language === "web" || !project.editable || project.ownerId === null || project.environment)
      return undefined;
    const projects = api.labProjects(token);
    return {
      start: async (stdin: string, http?: LabHttpRequest[]) => {
        await beforeRun();
        return (await projects.run(project.id, stdin || undefined, http)).run;
      },
      poll: async (id: string) => (await api.labRun(token, id)).run,
    };
  }, [token, project.id, project.language, project.editable, project.ownerId, project.environment, beforeRun]);
}

function TerminalArea({
  token,
  project,
  beforeStart,
}: {
  token: string;
  project: LabProject;
  beforeStart: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(0);
  if (project.language === "web" || !project.editable || project.ownerId === null) return null;
  if (open) return <LabTerminal key={open} token={token} projectId={project.id} onClose={() => setOpen(0)} />;
  return (
    <div className="flex justify-end">
      <Button
        type="button"
        variant="secondary"
        onClick={async () => {
          await beforeStart();
          setOpen((n) => n + 1);
        }}
      >
        {t("lab.terminal.open")}
      </Button>
    </div>
  );
}

function OwnProjectEditor({ token, initial, onReady, showVersions = true }: EditorProps) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const projects = useMemo(() => api.labProjects(token), [token]);
  const [files, setFiles] = useState<LabFiles>(initial.files);
  const [state, setState] = useState<"saved" | "saving" | "dirty" | "conflict">("saved");
  const [error, setError] = useState<string | null>(null);
  // A restored version replaces the files the editors started from.
  const [generation, setGeneration] = useState(0);
  const revision = useRef(initial.revision);
  const pending = useRef<LabFiles | null>(null);
  const saving = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    // One save at a time; changes made meanwhile follow in the next one.
    while (saving.current) await saving.current;
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    setState("saving");
    saving.current = projects
      .save(initial.id, { files: next, revision: revision.current })
      .then(
        (r) => {
          revision.current = r.project.revision;
          setState(pending.current ? "dirty" : "saved");
        },
        (e: unknown) => {
          if (e instanceof ApiRequestError && e.code === "lab_project_changed") setState("conflict");
          else {
            pending.current ??= next;
            setState("dirty");
          }
          setError(errorText(e));
        },
      )
      .finally(() => {
        saving.current = null;
      });
    await saving.current;
  }, [projects, initial.id, errorText]);

  useEffect(() => {
    onReady?.({ flush: save });
  }, [onReady, save]);

  // Unsaved changes go when the page is left.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (pending.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      if (pending.current) void save();
    };
  }, [save]);

  function change(next: LabFiles) {
    setFiles(next);
    if (!initial.editable) return;
    pending.current = next;
    setState("dirty");
    setError(null);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), SAVE_AFTER_MS);
  }

  const runner = useRunner(token, initial, save);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>{initial.editable ? t(`lab.state.${state}`) : t("lab.readOnly", { name: initial.ownerName })}</span>
        {state === "conflict" && (
          <Button type="button" variant="secondary" className="text-xs" onClick={() => window.location.reload()}>
            {t("lab.reloadProject")}
          </Button>
        )}
      </div>
      <ErrorText error={error} />
      <LabWorkbench
        key={generation}
        language={initial.language}
        files={files}
        onChange={change}
        readOnly={!initial.editable}
        runner={runner}
        extra={
          initial.environment ? (
            initial.editable && (
              <LabSessionArea
                token={token}
                project={initial}
                beforeStart={save}
                onProject={(project) => {
                  // The session's files came back: they are the project now.
                  revision.current = project.revision;
                  pending.current = null;
                  setFiles(project.files);
                  setGeneration((g) => g + 1);
                  setState("saved");
                }}
              />
            )
          ) : (
            <TerminalArea token={token} project={initial} beforeStart={save} />
          )
        }
      />
      {initial.environment && initial.role === "owner" && <LabSessionGitHolder token={token} initial={initial} />}
      {initial.environment && initial.editable && (
        <LabMilestones
          token={token}
          project={initial}
          beforeCheck={save}
          onProject={(project) => {
            // Back at a milestone: its files are the project's now.
            revision.current = project.revision;
            pending.current = null;
            setFiles(project.files);
            setGeneration((g) => g + 1);
            setState("saved");
          }}
        />
      )}
      {showVersions && initial.editable && (
        <Versions
          token={token}
          projectId={initial.id}
          beforeSave={save}
          restore={async (v) => {
            const project = (await projects.restore(initial.id, v.id)).project;
            revision.current = project.revision;
            pending.current = null;
            setFiles(project.files);
            setGeneration((g) => g + 1);
            setState("saved");
          }}
        />
      )}
    </div>
  );
}

/** The Git card keeps the project's link as it changes, apart from the editor's files. */
function LabSessionGitHolder({ token, initial }: { token: string; initial: LabProject }) {
  const [project, setProject] = useState(initial);
  return <LabSessionGit token={token} project={project} onProject={setProject} />;
}

function SharedProjectEditor({ token, initial, onReady, showVersions = true }: EditorProps) {
  const { t } = useI18n();
  const { provider, status, role } = useCollab(initial.collabDocId!);
  const peers = usePeers(provider);
  const map = useMemo(() => provider?.doc.getMap<Y.Text>(LAB_COLLAB_FILES), [provider]);
  const settle = useCallback(() => wait(SHARED_SETTLE_MS), []);
  useEffect(() => {
    onReady?.({ flush: settle });
  }, [onReady, settle]);
  const editable = initial.editable && role !== "viewer";
  const runner = useRunner(token, { ...initial, editable }, settle);

  if (!provider || !map || status === "connecting")
    return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  return (
    <div className="space-y-4">
      <PresenceBar peers={peers} status={status} role={role} />
      <LabWorkbench
        language={initial.language}
        files={{}}
        collab={{ map, awareness: provider.awareness }}
        readOnly={!editable}
        runner={runner}
        extra={<TerminalArea token={token} project={{ ...initial, editable }} beforeStart={settle} />}
      />
      {showVersions && editable && (
        <Versions
          token={token}
          projectId={initial.id}
          beforeSave={settle}
          restore={async (v) => {
            // Everyone editing sees the version come back, as one change of the shared document.
            const files = (await api.labProjects(token).versionFiles(initial.id, v.id)).files;
            provider.doc.transact(() => {
              for (const name of [...map.keys()]) if (files[name] === undefined) map.delete(name);
              for (const [name, text] of Object.entries(files)) {
                let y = map.get(name);
                if (!y) {
                  y = new Y.Text();
                  map.set(name, y);
                }
                y.delete(0, y.length);
                y.insert(0, text);
              }
            });
          }}
        />
      )}
    </div>
  );
}

function Versions({
  token,
  projectId,
  beforeSave,
  restore,
}: {
  token: string;
  projectId: string;
  beforeSave: () => Promise<void>;
  restore: (v: LabProjectVersion) => Promise<void>;
}) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const projects = useMemo(() => api.labProjects(token), [token]);
  const [versions, setVersions] = useState<LabProjectVersion[] | null>(null);
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      projects.versions(projectId).then(
        (r) => setVersions(r.versions),
        (e) => setError(errorText(e)),
      ),
    [projects, projectId, errorText],
  );
  useEffect(() => {
    void load();
  }, [load]);

  async function keep() {
    setBusy(true);
    setError(null);
    try {
      await beforeSave();
      await projects.saveVersion(projectId, label.trim());
      setLabel("");
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function back(v: LabProjectVersion) {
    if (!(await askConfirm(t("lab.versions.restoreConfirm", { label: v.label || dateTime(v.createdAt) })))) return;
    setBusy(true);
    setError(null);
    try {
      await beforeSave();
      await restore(v);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{t("lab.versions.title")}</h2>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void keep();
        }}
      >
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={t("lab.versions.labelPlaceholder")}
          maxLength={200}
          className="min-w-48 flex-1"
        />
        <Button type="submit" variant="secondary" disabled={busy}>
          {t("lab.versions.save")}
        </Button>
      </form>
      <ErrorText error={error} />
      {versions && versions.length === 0 && <p className="text-sm text-slate-500">{t("lab.versions.empty")}</p>}
      {versions && versions.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 break-words">
                <span className="font-medium">{v.label || t("lab.versions.unnamed")}</span>
                <span className="text-slate-500">
                  {" "}
                  · {dateTime(v.createdAt)}
                  {v.createdByName && ` · ${v.createdByName}`}
                </span>
              </span>
              <Button type="button" variant="ghost" className="text-xs" disabled={busy} onClick={() => void back(v)}>
                {t("lab.versions.restore")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Shares the project with people of the organisation; from then on it is edited together. */
function ShareCard({
  token,
  project,
  beforeShare,
  onChange,
}: {
  token: string;
  project: LabProject;
  beforeShare: () => Promise<void>;
  onChange: (p: LabProject) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const projects = useMemo(() => api.labProjects(token), [token]);

  async function share(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await beforeShare();
      onChange((await projects.share(project.id, { email: email.trim(), role })).project);
      setEmail("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(userId: string) {
    setBusy(true);
    setError(null);
    try {
      await projects.unshare(project.id, userId);
      onChange((await projects.get(project.id)).project);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{t("lab.share.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("lab.share.subtitle")}</p>
      </div>
      <form onSubmit={share} className="flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1">
          <Field label={t("lab.share.email")}>
            <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
        </div>
        <Field label={t("lab.share.role")}>
          <Select value={role} onChange={(e) => setRole(e.target.value as "editor" | "viewer")}>
            <option value="editor">{t("lab.share.editor")}</option>
            <option value="viewer">{t("lab.share.viewer")}</option>
          </Select>
        </Field>
        <Button type="submit" variant="secondary" disabled={busy || !email.trim()}>
          {t("lab.share.add")}
        </Button>
      </form>
      <ErrorText error={error} />
      {project.members.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {project.members.map((m) => (
            <li key={m.userId} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 break-words">
                {m.name} <span className="text-slate-500">· {t(`lab.share.${m.role}`)}</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                className="text-xs"
                disabled={busy}
                onClick={() => void remove(m.userId)}
              >
                {t("lab.share.remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

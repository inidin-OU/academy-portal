"use client";

import { useEffect, useState } from "react";
import type { GitRepoView, LabGitSync, LabProject } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { Button, ErrorText, Field, Select } from "../ui";

/**
 * Git in the project's sessions (ADR 0195): link it to one of the person's repositories; its
 * sessions get a clone, and what is pushed to origin there goes into the repository.
 */
export function LabSessionGit({
  token,
  project,
  onProject,
}: {
  token: string;
  project: LabProject;
  onProject: (p: LabProject) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [repos, setRepos] = useState<GitRepoView[] | null>(null);
  const [choice, setChoice] = useState("");
  const [sync, setSync] = useState<LabGitSync | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (project.git) return;
    api
      .gitRepos(token)
      .list()
      .then(
        (r) => setRepos(r.enabled ? r.repos : []),
        () => setRepos([]),
      );
  }, [token, project.git]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const link = (repoId: string | null) =>
    act(async () => onProject((await api.labSessionGit(token).link(project.id, repoId)).project));

  if (!project.environment?.git) return null;
  if (!project.git && (!repos || repos.length === 0)) return null;
  return (
    <section
      className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
      data-testid="lab-session-git"
    >
      <div>
        <h2 className="font-semibold">{t("lab.sessionGit.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          {project.git ? t("lab.sessionGit.linkedHint", { name: project.git.name }) : t("lab.sessionGit.hint")}
        </p>
      </div>
      <ErrorText error={error} />
      {notice && <p className="text-sm text-green-700 dark:text-green-400">{notice}</p>}
      {!project.git ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <Field label={t("lab.sessionGit.repo")}>
              <Select value={choice} onChange={(e) => setChoice(e.target.value)}>
                <option value="">{t("lab.sessionGit.choose")}</option>
                {repos!.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Button type="button" disabled={busy || !choice} onClick={() => void link(choice)}>
            {t("lab.sessionGit.link")}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              className="text-xs"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  const r = (await api.labSessionGit(token).sync(project.id)).sync;
                  setSync(r);
                  if (!r.updated.length && !r.rejected.length) setNotice(t("lab.sessionGit.nothing"));
                })
              }
            >
              {t("lab.sessionGit.sync")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="text-xs"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await api.labSessionGit(token).fetch(project.id);
                  setNotice(t("lab.sessionGit.fetched"));
                })
              }
            >
              {t("lab.sessionGit.fetch")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="text-xs"
              disabled={busy}
              onClick={async () => {
                if (await askConfirm(t("lab.sessionGit.unlinkConfirm", { name: project.git!.name }))) await link(null);
              }}
            >
              {t("lab.sessionGit.unlink")}
            </Button>
          </div>
          {sync && (sync.updated.length > 0 || sync.rejected.length > 0) && (
            <ul className="space-y-1 text-sm" data-testid="lab-session-git-sync">
              {sync.updated.map((u) => (
                <li key={u.ref} className="text-green-700 dark:text-green-400">
                  ✓ {u.ref.replace(/^refs\/(heads|tags)\//, "")} · {t(`lab.sessionGit.kind.${u.kind}`)}
                </li>
              ))}
              {sync.rejected.map((r) => (
                <li key={r.ref} className="text-red-700 dark:text-red-400">
                  ✗ {r.ref.replace(/^refs\/(heads|tags)\//, "")} · {t("lab.sessionGit.rejected")}
                  <span className="block text-xs text-slate-500">{r.reason}</span>
                </li>
              ))}
              {sync.message && <li className="text-xs whitespace-pre-wrap text-slate-500">{sync.message}</li>}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

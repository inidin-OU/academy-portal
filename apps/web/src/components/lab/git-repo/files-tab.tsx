"use client";

/** The files tab: browsing and editing files, committing, and the first commit. */

import { useCallback, useEffect, useState } from "react";
import {
  GIT_BRANCH,
  GIT_PATH,
  type GitFileView,
  type GitRefsView,
  type GitRepoView,
  type GitTreeView,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, Field, Input, Textarea } from "../../ui";
import { Edit } from "./common";

/** Folders and files at a branch or tag; on a branch a file can be changed, added or removed with a commit. */
export function FilesTab({
  token,
  repo,
  refs,
  gitRef,
  isBranch,
  onChanged,
}: {
  token: string;
  repo: GitRepoView;
  refs: GitRefsView;
  gitRef: string | null;
  isBranch: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t, number } = useI18n();
  const errorText = useErrorText();
  const git = api.gitRepos(token);
  const [path, setPath] = useState("");
  const [tree, setTree] = useState<GitTreeView | null>(null);
  const [file, setFile] = useState<GitFileView | null>(null);
  // An edit: the file's path, its new text, and where it is committed.
  const [edit, setEdit] = useState<Edit | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (dir: string) => {
      if (!gitRef) return;
      setError(null);
      try {
        setTree(await api.gitRepos(token).tree(repo.id, gitRef, dir));
        setPath(dir);
        setFile(null);
        setEdit(null);
      } catch (e) {
        setError(errorText(e));
      }
    },
    [token, repo.id, gitRef, errorText],
  );
  useEffect(() => void load(""), [load]);

  const open = async (p: string) => {
    try {
      setFile(await git.file(repo.id, gitRef!, p));
      setEdit(null);
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (!gitRef) return <FirstCommit token={token} repo={repo} onDone={onChanged} />;
  const crumbs = path ? path.split("/") : [];
  const head = refs.branches.find((b) => b.name === gitRef)?.sha ?? null;
  return (
    <div className="space-y-3">
      <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label={t("lab.gitRepo.path")}>
        <button type="button" className="font-mono text-brand-600" onClick={() => void load("")}>
          {repo.name}
        </button>
        {crumbs.map((c, i) => (
          <span key={i} className="flex items-center gap-1">
            <span className="text-slate-400">/</span>
            <button
              type="button"
              className="font-mono break-all text-brand-600"
              onClick={() => void load(crumbs.slice(0, i + 1).join("/"))}
            >
              {c}
            </button>
          </span>
        ))}
      </nav>
      <ErrorText error={error} />
      {edit ? (
        <CommitForm
          token={token}
          repo={repo}
          refs={refs}
          branch={gitRef}
          parent={head}
          edit={edit}
          onChange={setEdit}
          onCancel={() => setEdit(null)}
          onDone={async () => {
            await onChanged();
            await load(path);
          }}
        />
      ) : file ? (
        <Card className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 font-mono text-sm font-semibold break-all">{file.path}</p>
            <span className="text-xs text-slate-500">{t("lab.gitRepo.bytes", { size: number(file.size) })}</span>
          </div>
          {file.text === null ? (
            <p className="text-sm text-slate-500">{t("lab.gitRepo.binary")}</p>
          ) : (
            <pre className="max-h-[60vh] overflow-auto rounded-lg bg-slate-50 p-3 font-mono text-xs leading-5 dark:bg-slate-900">
              {file.text}
            </pre>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" className="text-xs" onClick={() => setFile(null)}>
              {t("lab.gitRepo.back")}
            </Button>
            {isBranch && file.text !== null && (
              <Button
                type="button"
                className="text-xs"
                onClick={() => setEdit({ path: file.path, text: file.text!, isNew: false })}
              >
                {t("lab.gitRepo.edit")}
              </Button>
            )}
            {isBranch && (
              <Button
                type="button"
                variant="ghost"
                className="text-xs text-red-600! dark:text-red-400!"
                onClick={() => setEdit({ path: file.path, text: "", isNew: false, remove: true })}
              >
                {t("lab.gitRepo.removeFile")}
              </Button>
            )}
          </div>
        </Card>
      ) : (
        <Card className="min-w-0 space-y-1 p-2!">
          {tree?.entries.length === 0 && <p className="p-2 text-sm text-slate-500">{t("lab.gitRepo.emptyFolder")}</p>}
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {tree?.entries.map((e) => (
              <li key={e.path}>
                <button
                  type="button"
                  disabled={e.kind === "submodule"}
                  onClick={() => void (e.kind === "folder" ? load(e.path) : open(e.path))}
                  className="flex w-full min-w-0 items-center gap-2 px-2 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-900"
                >
                  <span aria-hidden className="w-4 shrink-0 text-slate-400">
                    {e.kind === "folder" ? "▸" : "·"}
                  </span>
                  <span className="min-w-0 flex-1 font-mono break-all">
                    {e.name}
                    {e.kind === "folder" ? "/" : ""}
                  </span>
                  {e.size !== null && <span className="shrink-0 text-xs text-slate-400">{number(e.size)}</span>}
                </button>
              </li>
            ))}
          </ul>
          {isBranch && (
            <div className="p-2">
              <Button
                type="button"
                variant="secondary"
                className="text-xs"
                onClick={() => setEdit({ path: path ? `${path}/` : "", text: "", isNew: true })}
              >
                {t("lab.gitRepo.newFile")}
              </Button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

/** The change and its commit: message, and the branch it goes to (this one or a new one). */
export function CommitForm({
  token,
  repo,
  branch,
  parent,
  edit,
  onChange,
  onCancel,
  onDone,
}: {
  token: string;
  repo: GitRepoView;
  refs: GitRefsView;
  branch: string;
  parent: string | null;
  edit: Edit;
  onChange: (e: Edit) => void;
  onCancel: () => void;
  onDone: () => Promise<void>;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [message, setMessage] = useState(edit.remove ? t("lab.gitRepo.removeMessage", { path: edit.path }) : "");
  const [target, setTarget] = useState<"same" | "new">("same");
  const [newBranch, setNewBranch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pathOk = GIT_PATH.test(edit.path);
  const branchOk = target === "same" || GIT_BRANCH.test(newBranch);
  async function commit() {
    setBusy(true);
    setError(null);
    try {
      await api.gitRepos(token).commitFiles(repo.id, {
        branch: target === "same" ? branch : newBranch,
        parent,
        message: message.trim(),
        changes: [{ path: edit.path, content: edit.remove ? null : edit.text }],
      });
      await onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="min-w-0 space-y-3">
      {edit.isNew ? (
        <Field label={t("lab.gitRepo.filePath")} hint={t("lab.gitRepo.filePathHint")}>
          <Input
            value={edit.path}
            onChange={(e) => onChange({ ...edit, path: e.target.value })}
            className="font-mono"
            spellCheck={false}
          />
        </Field>
      ) : (
        <p className="font-mono text-sm font-semibold break-all">
          {edit.remove ? t("lab.gitRepo.removing", { path: edit.path }) : edit.path}
        </p>
      )}
      {!edit.remove && (
        <Textarea
          value={edit.text}
          onChange={(e) => onChange({ ...edit, text: e.target.value })}
          rows={14}
          className="font-mono text-xs"
          spellCheck={false}
          aria-label={t("lab.gitRepo.content")}
        />
      )}
      <Field label={t("lab.gitRepo.message")}>
        <Input value={message} maxLength={2000} onChange={(e) => setMessage(e.target.value)} />
      </Field>
      <fieldset className="space-y-1 text-sm">
        <label className="flex items-center gap-2">
          <input type="radio" checked={target === "same"} onChange={() => setTarget("same")} />{" "}
          {t("lab.gitRepo.toBranch", { branch })}
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={target === "new"} onChange={() => setTarget("new")} />{" "}
          {t("lab.gitRepo.toNewBranch")}
        </label>
        {target === "new" && (
          <Input
            value={newBranch}
            onChange={(e) => setNewBranch(e.target.value)}
            className="font-mono"
            placeholder="feature/menu"
            spellCheck={false}
            aria-label={t("lab.gitRepo.branchName")}
          />
        )}
      </fieldset>
      <ErrorText error={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="button" disabled={busy || !message.trim() || !pathOk || !branchOk} onClick={() => void commit()}>
          {t("lab.gitRepo.commit")}
        </Button>
      </div>
    </Card>
  );
}

/** An empty repository: its first file makes the first commit on main. */
export function FirstCommit({
  token,
  repo,
  onDone,
}: {
  token: string;
  repo: GitRepoView;
  onDone: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [edit, setEdit] = useState<Edit>({ path: "README.md", text: `# ${repo.name}\n`, isNew: true });
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-500">{t("lab.gitRepo.emptyRepo")}</p>
      <CommitForm
        token={token}
        repo={repo}
        refs={{ head: null, branches: [], tags: [] }}
        branch="main"
        parent={null}
        edit={edit}
        onChange={setEdit}
        onCancel={() => setEdit({ path: "README.md", text: "", isNew: true })}
        onDone={onDone}
      />
    </div>
  );
}

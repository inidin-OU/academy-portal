"use client";

/** The branches tab: branches and tags, merging, and resolving conflicts. */

import { useState } from "react";
import { GIT_BRANCH, type GitMergePreview, type GitRefsView, type GitRepoView } from "@academy/contracts";
import { api } from "@/lib/api";
import { conflictBlocks, resolveBlock } from "@/lib/git-conflicts";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { Badge, Button, Card, ErrorText, Field, Input, Select, Textarea } from "../../ui";
import { short } from "./common";

/** Branches and tags; a new branch from any of them, and removing a branch that isn't the default. */
export function BranchesTab({
  token,
  repo,
  refs,
  onChanged,
}: {
  token: string;
  repo: GitRepoView;
  refs: GitRefsView;
  onChanged: () => Promise<void>;
}) {
  const { t, relative } = useI18n();
  const errorText = useErrorText();
  const [name, setName] = useState("");
  const [from, setFrom] = useState(refs.head ?? refs.branches[0]?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const list = (items: GitRefsView["branches"], kind: "branch" | "tag") => (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {items.map((b) => (
        <li key={b.name} className="flex flex-wrap items-center gap-2 py-2 text-sm">
          <span className="min-w-0 font-mono font-semibold break-all">{b.name}</span>
          {kind === "branch" && b.name === refs.head && <Badge tone="brand">{t("lab.gitRepo.default")}</Badge>}
          <span className="min-w-0 flex-1 truncate text-xs text-slate-500">
            <code>{short(b.sha)}</code> · {b.subject} · {relative(b.date)}
          </span>
          {kind === "branch" && b.name !== refs.head && (
            <Button
              type="button"
              variant="ghost"
              className="text-xs text-red-600! dark:text-red-400!"
              disabled={busy}
              onClick={async () => {
                if (await askConfirm(t("lab.gitRepo.deleteBranchConfirm", { name: b.name })))
                  await act(() => api.gitRepos(token).deleteBranch(repo.id, b.name));
              }}
            >
              {t("lab.gitRepo.deleteBranch")}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
  if (!refs.branches.length) return <p className="text-sm text-slate-500">{t("lab.gitRepo.emptyRepo")}</p>;
  return (
    <div className="space-y-3">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-40 flex-1">
            <Field label={t("lab.gitRepo.branchName")}>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="font-mono"
                placeholder="feature/menu"
                spellCheck={false}
              />
            </Field>
          </div>
          <div className="min-w-32">
            <Field label={t("lab.gitRepo.from")}>
              <Select value={from} onChange={(e) => setFrom(e.target.value)}>
                {[...refs.branches, ...refs.tags].map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Button
            type="button"
            disabled={busy || !GIT_BRANCH.test(name)}
            onClick={() =>
              void act(async () => {
                await api.gitRepos(token).createBranch(repo.id, { name, from });
                setName("");
              })
            }
          >
            {t("lab.gitRepo.createBranch")}
          </Button>
        </div>
        <ErrorText error={error} />
      </Card>
      <MergePanel token={token} repo={repo} refs={refs} onChanged={onChanged} />
      <Card>
        <h3 className="font-semibold">{t("lab.gitRepo.branches")}</h3>
        {list(refs.branches, "branch")}
      </Card>
      {refs.tags.length > 0 && (
        <Card>
          <h3 className="font-semibold">{t("lab.gitRepo.tags")}</h3>
          {list(refs.tags, "tag")}
        </Card>
      )}
    </div>
  );
}

/** The merge's button, and how many conflicts are still open. */
export function MergeActions({ open, busy, onMerge }: { open: number; busy: boolean; onMerge: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {open > 0 && (
        <span className="text-xs text-amber-700 dark:text-amber-300">
          {t("lab.gitRepo.merge.open", { count: open })}
        </span>
      )}
      <Button type="button" disabled={busy || open > 0} onClick={onMerge}>
        {t("lab.gitRepo.merge.do")}
      </Button>
    </div>
  );
}

/**
 * Merging (ADR 0206): what a merge would give, then the merge. Conflicts are resolved file by
 * file: each conflicting part takes one side, both, or is edited by hand; the merge waits until no
 * conflict markers are left.
 */
export function MergePanel({
  token,
  repo,
  refs,
  onChanged,
}: {
  token: string;
  repo: GitRepoView;
  refs: GitRefsView;
  onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const others = (into: string) => [...refs.branches, ...refs.tags].filter((b) => b.name !== into);
  const first = refs.head ?? refs.branches[0]!.name;
  const [into, setInto] = useState(first);
  const [from, setFrom] = useState(others(first)[0]?.name ?? "");
  const [preview, setPreview] = useState<GitMergePreview | null>(null);
  const [resolved, setResolved] = useState<Record<string, string | null>>({});
  const [noFf, setNoFf] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (!from) return null;

  async function look() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const p = await api.gitRepos(token).mergePreview(repo.id, { into, from });
      setPreview(p);
      setResolved(Object.fromEntries(p.conflicts.map((c) => [c.path, c.merged])));
      setMessage(`Merge ${from} into ${into}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function merge() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.gitRepos(token).merge(repo.id, {
        into,
        from,
        ours: preview.ours,
        theirs: preview.theirs,
        noFastForward: noFf,
        message: message.trim() || undefined,
        resolutions: preview.conflicts.map((c) => ({ path: c.path, content: resolved[c.path] ?? null })),
      });
      setDone(
        t(r.kind === "fast-forward" ? "lab.gitRepo.merge.didFastForward" : "lab.gitRepo.merge.didMerge", {
          from,
          into,
        }),
      );
      setPreview(null);
      await onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const open =
    preview?.conflicts.filter((c) => {
      const r = resolved[c.path];
      return typeof r === "string" && conflictBlocks(r).length > 0;
    }) ?? [];
  return (
    <Card className="min-w-0 space-y-3">
      <h3 className="font-semibold">{t("lab.gitRepo.merge.title")}</h3>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-32 flex-1">
          <Field label={t("lab.gitRepo.merge.from")}>
            <Select
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPreview(null);
              }}
            >
              {others(into).map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="min-w-32 flex-1">
          <Field label={t("lab.gitRepo.merge.into")}>
            <Select
              value={into}
              onChange={(e) => {
                setInto(e.target.value);
                setPreview(null);
              }}
            >
              {refs.branches.map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Button type="button" variant="secondary" disabled={busy || from === into} onClick={() => void look()}>
          {t("lab.gitRepo.merge.preview")}
        </Button>
      </div>
      {preview && (
        <p className="text-sm">
          {t(`lab.gitRepo.merge.kind.${preview.kind}`, { from, into, count: preview.conflicts.length })}
        </p>
      )}
      {preview?.kind === "fast-forward" && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={noFf} onChange={(e) => setNoFf(e.target.checked)} />{" "}
          {t("lab.gitRepo.merge.noFastForward")}
        </label>
      )}
      {preview?.conflicts.map((c) => (
        <ConflictFile
          key={c.path}
          conflict={c}
          value={resolved[c.path]}
          onChange={(v) => setResolved((r) => ({ ...r, [c.path]: v }))}
          from={from}
          into={into}
        />
      ))}
      {preview && preview.kind !== "up-to-date" && (preview.kind !== "fast-forward" || noFf) && (
        <Field label={t("lab.gitRepo.message")}>
          <Input value={message} maxLength={2000} onChange={(e) => setMessage(e.target.value)} />
        </Field>
      )}
      {preview && preview.kind !== "up-to-date" && (
        <MergeActions open={open.length} busy={busy} onMerge={() => void merge()} />
      )}
      {done && <p className="text-sm text-emerald-700 dark:text-emerald-300">{done}</p>}
      <ErrorText error={error} />
    </Card>
  );
}

/** One conflicted file: each conflicting part with both sides and a choice, and the result, editable. */
export function ConflictFile({
  conflict,
  value,
  onChange,
  from,
  into,
}: {
  conflict: GitMergePreview["conflicts"][number];
  value: string | null | undefined;
  onChange: (v: string | null) => void;
  from: string;
  into: string;
}) {
  const { t } = useI18n();
  const text = value ?? "";
  const blocks = value ? conflictBlocks(value) : [];
  // A side deleted the file: keep one side's file, or delete it.
  if (conflict.merged === null) {
    return (
      <div className="space-y-2 rounded-lg border border-amber-300 p-3 dark:border-amber-800">
        <p className="font-mono text-sm font-semibold break-all">{conflict.path}</p>
        <p className="text-xs text-slate-500">{t("lab.gitRepo.merge.deletedOnOneSide")}</p>
        <div className="flex flex-wrap gap-2">
          {conflict.ours !== null && (
            <Button
              type="button"
              variant={value === conflict.ours ? "primary" : "secondary"}
              className="text-xs"
              onClick={() => onChange(conflict.ours)}
            >
              {t("lab.gitRepo.merge.keepSide", { branch: into })}
            </Button>
          )}
          {conflict.theirs !== null && (
            <Button
              type="button"
              variant={value === conflict.theirs ? "primary" : "secondary"}
              className="text-xs"
              onClick={() => onChange(conflict.theirs)}
            >
              {t("lab.gitRepo.merge.keepSide", { branch: from })}
            </Button>
          )}
          <Button
            type="button"
            variant={value === null ? "primary" : "secondary"}
            className="text-xs"
            onClick={() => onChange(null)}
          >
            {t("lab.gitRepo.merge.deleteFile")}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="min-w-0 space-y-2 rounded-lg border border-amber-300 p-3 dark:border-amber-800">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 font-mono text-sm font-semibold break-all">{conflict.path}</p>
        <Badge tone={blocks.length ? "amber" : "green"}>
          {blocks.length ? t("lab.gitRepo.merge.parts", { count: blocks.length }) : t("lab.gitRepo.merge.resolved")}
        </Badge>
      </div>
      {blocks.map((b, i) => (
        <div key={i} className="space-y-1">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">{into}</p>
              <pre className="overflow-x-auto rounded bg-sky-50 p-2 font-mono text-xs dark:bg-sky-950">
                {b.ours || " "}
              </pre>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-slate-500">{from}</p>
              <pre className="overflow-x-auto rounded bg-violet-50 p-2 font-mono text-xs dark:bg-violet-950">
                {b.theirs || " "}
              </pre>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              className="text-xs"
              onClick={() => onChange(resolveBlock(text, i, "ours"))}
            >
              {t("lab.gitRepo.merge.take", { branch: into })}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="text-xs"
              onClick={() => onChange(resolveBlock(text, i, "theirs"))}
            >
              {t("lab.gitRepo.merge.take", { branch: from })}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="text-xs"
              onClick={() => onChange(resolveBlock(text, i, "both"))}
            >
              {t("lab.gitRepo.merge.both")}
            </Button>
          </div>
        </div>
      ))}
      <Textarea
        value={text}
        onChange={(e) => onChange(e.target.value)}
        rows={Math.min(16, Math.max(4, text.split("\n").length + 1))}
        className="font-mono text-xs"
        spellCheck={false}
        aria-label={t("lab.gitRepo.merge.result", { path: conflict.path })}
      />
    </div>
  );
}

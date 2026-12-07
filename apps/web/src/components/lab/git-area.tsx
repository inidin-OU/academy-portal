"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { AccessTokenView, GitReposResponse } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { CopyBox } from "@/components/access-tokens";
import { Button, Card, ErrorText } from "../ui";
import { GitTokensFold, NewRepoButton } from "./git-dialogs";

const megabytes = (bytes: number) => (bytes / (1024 * 1024)).toLocaleString(undefined, { maximumFractionDigits: 1 });

/**
 * The lab's Git area (ADR 0188): the person's private repositories with their clone addresses, and
 * the Git tokens that clone and push them from a computer or a lab session.
 */
export function GitArea({ token }: { token: string }) {
  const { t, relative } = useI18n();
  const errorText = useErrorText();
  const repos = api.gitRepos(token);
  const [state, setState] = useState<GitReposResponse | null>(null);
  const [gitTokens, setGitTokens] = useState<AccessTokenView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api
      .gitRepos(token)
      .list()
      .then(setState, (e) => setError(errorText(e)));
    api.myTokens(token).then(
      (r) => setGitTokens(r.tokens.filter((x) => x.scope === "git")),
      () => setGitTokens([]),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!state) return error ? <ErrorText error={error} /> : null;
  const { limits, usage } = state;
  return (
    <section className="space-y-3" data-testid="git-area">
      <div>
        <h2 className="font-semibold">{t("lab.git.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("lab.git.subtitle")}</p>
      </div>
      {!state.enabled && <p className="text-sm text-amber-600">{t("lab.git.off")}</p>}
      <ErrorText error={error} />
      {state.enabled && (
        <div className="flex flex-wrap items-center gap-3">
          <NewRepoButton token={token} disabled={busy || usage.repos >= limits.repos} onCreated={load} />
          <p className="text-xs text-slate-500">
            {t("lab.git.usage", {
              repos: usage.repos,
              maxRepos: limits.repos,
              used: megabytes(usage.bytes),
              total: megabytes(limits.totalBytes),
              each: megabytes(limits.repoBytes),
            })}
          </p>
        </div>
      )}
      {state.repos.length > 0 && (
        <ul className="space-y-2">
          {state.repos.map((repo) => (
            <li key={repo.id}>
              <Card className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link
                    href={`/lab/git/${repo.id}`}
                    className="min-w-0 font-mono font-semibold break-all text-brand-600 hover:underline"
                  >
                    {repo.name}
                  </Link>
                  <p className="text-xs text-slate-500">
                    {megabytes(repo.sizeBytes)} MB ·{" "}
                    {repo.pushedAt ? t("lab.git.pushed", { when: relative(repo.pushedAt) }) : t("lab.git.neverPushed")}
                  </p>
                </div>
                {repo.description && <p className="text-sm text-slate-600 dark:text-slate-400">{repo.description}</p>}
                <CopyBox value={repo.cloneUrl} label={t("lab.git.cloneUrl")} />
                <div className="flex flex-wrap gap-2">
                  <Link
                    href={`/lab/git/${repo.id}`}
                    className="inline-flex items-center rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    {t("lab.git.open")}
                  </Link>
                  <Button
                    type="button"
                    variant="secondary"
                    className="text-xs"
                    disabled={busy || !repo.pushedAt}
                    onClick={() => void act(() => repos.bundle(repo))}
                  >
                    {t("lab.git.bundle")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-xs text-red-600! dark:text-red-400!"
                    disabled={busy}
                    onClick={async () => {
                      if (!(await askConfirm(t("lab.git.deleteConfirm", { name: repo.name })))) return;
                      await act(async () => {
                        await repos.remove(repo.id);
                        load();
                      });
                    }}
                  >
                    {t("lab.git.delete")}
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {state.enabled && <GitTokensFold token={token} tokens={gitTokens} busy={busy} act={act} onChanged={load} />}
    </section>
  );
}

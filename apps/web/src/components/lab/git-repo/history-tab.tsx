"use client";

/** The history tab: the commit graph, a commit's diff. */

import { useCallback, useEffect, useMemo, useState } from "react";
import { type GitCommitSummary, type GitCommitView, type GitRepoView } from "@academy/contracts";
import { api } from "@/lib/api";
import { graphRows, type GraphRow } from "@/lib/git-graph";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText } from "../../ui";
import { short } from "./common";

export const LANE = 12,
  ROW = 40,
  MAX_LANES = 8;

export function GraphCell({ row, commit }: { row: GraphRow; commit: GitCommitSummary }) {
  const width = Math.min(MAX_LANES, Math.max(row.before.length, row.after.length, row.col + 1)) * LANE;
  const x = (i: number) => Math.min(i, MAX_LANES - 1) * LANE + LANE / 2;
  const mid = ROW / 2;
  const lines: string[] = [];
  row.before.forEach((l, i) => {
    if (l) lines.push(`M${x(i)} 0 L${x(l === commit.sha ? row.col : i)} ${mid}`);
  });
  row.after.forEach((l, i) => {
    if (l)
      lines.push(
        `M${x((commit.parents.includes(l) && !row.before.slice(0, i + 1).includes(l)) || i === row.col ? row.col : i)} ${mid} L${x(i)} ${ROW}`,
      );
  });
  return (
    <svg width={width} height={ROW} className="shrink-0 text-brand-500" aria-hidden>
      {lines.map((d, i) => (
        <path key={i} d={d} stroke="currentColor" strokeWidth={2} fill="none" />
      ))}
      <circle
        cx={x(row.col)}
        cy={mid}
        r={4}
        className="fill-white stroke-brand-600 dark:fill-slate-950"
        strokeWidth={2}
      />
    </svg>
  );
}

/** The history newest first, of the chosen branch or of all, with a graph; a commit opens its diff. */
export function HistoryTab({ token, repo, gitRef }: { token: string; repo: GitRepoView; gitRef: string | null }) {
  const { t, relative } = useI18n();
  const errorText = useErrorText();
  const [all, setAll] = useState(true);
  const [commits, setCommits] = useState<GitCommitSummary[] | null>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<GitCommitView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    async (skip: number) => {
      try {
        const r = await api.gitRepos(token).commits(repo.id, { ...(all || !gitRef ? {} : { ref: gitRef }), skip });
        setCommits((cur) => (skip ? [...(cur ?? []), ...r.commits] : r.commits));
        setMore(r.more);
      } catch (e) {
        setError(errorText(e));
      }
    },
    [token, repo.id, gitRef, all, errorText],
  );
  useEffect(() => void load(0), [load]);
  const rows = useMemo(() => graphRows(commits ?? []), [commits]);

  if (open) return <CommitDiff view={open} onBack={() => setOpen(null)} />;
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />{" "}
        {t("lab.gitRepo.allBranches")}
      </label>
      <ErrorText error={error} />
      {commits?.length === 0 && <p className="text-sm text-slate-500">{t("lab.gitRepo.noCommits")}</p>}
      <Card className="min-w-0 p-0! overflow-hidden">
        <ul>
          {commits?.map((c, i) => (
            <li key={c.sha}>
              <button
                type="button"
                className="flex w-full min-w-0 items-center gap-2 pr-3 text-left hover:bg-slate-50 dark:hover:bg-slate-900"
                onClick={() =>
                  void api
                    .gitRepos(token)
                    .commit(repo.id, c.sha)
                    .then(setOpen, (e) => setError(errorText(e)))
                }
              >
                <span className="pl-2">
                  <GraphCell row={rows[i]!} commit={c} />
                </span>
                <span className="min-w-0 flex-1 py-1">
                  <span className="block truncate text-sm">{c.subject}</span>
                  <span className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
                    <code>{short(c.sha)}</code> · {c.author} · {relative(c.date)}
                    {c.refs.map((r) => (
                      <Badge key={r} tone={r.startsWith("refs/tags/") ? "amber" : "brand"}>
                        {r.replace(/^refs\/(heads|tags)\//, "")}
                      </Badge>
                    ))}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
      {more && (
        <Button type="button" variant="secondary" onClick={() => void load(commits?.length ?? 0)}>
          {t("lab.gitRepo.more")}
        </Button>
      )}
    </div>
  );
}

export function CommitDiff({ view, onBack }: { view: GitCommitView; onBack: () => void }) {
  const { t, date } = useI18n();
  const c = view.commit;
  return (
    <div className="min-w-0 space-y-3">
      <Button type="button" variant="secondary" className="text-xs" onClick={onBack}>
        {t("lab.gitRepo.back")}
      </Button>
      <Card className="space-y-1">
        <p className="font-semibold break-words">{c.subject}</p>
        {c.body && c.body !== c.subject && (
          <pre className="font-sans text-sm whitespace-pre-wrap text-slate-600 dark:text-slate-300">
            {c.body.split("\n").slice(1).join("\n").trim()}
          </pre>
        )}
        <p className="text-xs text-slate-500">
          <code>{short(c.sha)}</code> · {c.author} · {date(c.date, "long")}
        </p>
      </Card>
      {view.files.map((f) => (
        <Card key={f.path} className="min-w-0 space-y-2 p-0! overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 px-3 pt-3 text-sm">
            <Badge tone={f.status === "added" ? "green" : f.status === "deleted" ? "amber" : "slate"}>
              {t(`lab.gitRepo.status.${f.status}`)}
            </Badge>
            <span className="min-w-0 font-mono break-all">{f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}</span>
            {f.additions !== null && (
              <span className="text-xs text-slate-500">
                +{f.additions} −{f.deletions}
              </span>
            )}
          </div>
          {f.patch ? (
            <pre className="overflow-x-auto px-0 pb-2 font-mono text-xs leading-5">
              {f.patch
                .split("\n")
                .filter((l) => !/^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode)/.test(l))
                .map((l, i) => (
                  <div
                    key={i}
                    className={`px-3 ${l.startsWith("+") ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : l.startsWith("-") ? "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200" : l.startsWith("@@") ? "text-slate-400" : ""}`}
                  >
                    {l || " "}
                  </div>
                ))}
            </pre>
          ) : (
            <p className="px-3 pb-3 text-xs text-slate-500">
              {f.binary ? t("lab.gitRepo.binary") : t("lab.gitRepo.diffCut")}
            </p>
          )}
        </Card>
      ))}
      {view.truncated && <p className="text-xs text-slate-500">{t("lab.gitRepo.diffCut")}</p>}
    </div>
  );
}

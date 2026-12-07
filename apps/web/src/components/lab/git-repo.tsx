"use client";

import { useCallback, useEffect, useState } from "react";
import { type GitRefsView, type GitRepoView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { CopyBox } from "@/components/access-tokens";
import { Button, Card, ErrorText, Field, Select } from "../ui";
import { Tab } from "./git-repo/common";
import { FilesTab } from "./git-repo/files-tab";
import { HistoryTab } from "./git-repo/history-tab";
import { BranchesTab } from "./git-repo/branches-tab";

export function GitRepoBrowser({ token, repo }: { token: string; repo: GitRepoView }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const git = api.gitRepos(token);
  const [refs, setRefs] = useState<GitRefsView | null>(null);
  const [ref, setRef] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("files");
  const [error, setError] = useState<string | null>(null);

  const loadRefs = useCallback(async () => {
    try {
      const r = await api.gitRepos(token).refs(repo.id);
      setRefs(r);
      setRef((cur) =>
        cur && [...r.branches, ...r.tags].some((b) => b.name === cur) ? cur : (r.head ?? r.branches[0]?.name ?? null),
      );
    } catch (e) {
      setError(errorText(e));
    }
  }, [token, repo.id, errorText]);
  useEffect(() => void loadRefs(), [loadRefs]);

  if (!refs)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const isBranch = !!ref && refs.branches.some((b) => b.name === ref);
  const tabs: Tab[] = ["files", "history", "branches"];
  return (
    <div className="min-w-0 space-y-4">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          {ref && (
            <div className="min-w-0 flex-1">
              <Field label={t("lab.gitRepo.ref")}>
                <Select value={ref} onChange={(e) => setRef(e.target.value)}>
                  <optgroup label={t("lab.gitRepo.branches")}>
                    {refs.branches.map((b) => (
                      <option key={b.name} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                  </optgroup>
                  {refs.tags.length > 0 && (
                    <optgroup label={t("lab.gitRepo.tags")}>
                      {refs.tags.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </Select>
              </Field>
            </div>
          )}
          {ref && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                className="text-xs"
                onClick={() => void git.zip(repo, ref).catch((e) => setError(errorText(e)))}
              >
                {t("lab.gitRepo.zip")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="text-xs"
                onClick={() => void git.bundle(repo).catch((e) => setError(errorText(e)))}
              >
                {t("lab.git.bundle")}
              </Button>
            </div>
          )}
        </div>
        <CopyBox value={repo.cloneUrl} label={t("lab.git.cloneUrl")} />
      </Card>
      <ErrorText error={error} />
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800" role="tablist">
        {tabs.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`shrink-0 px-3 py-2 text-sm ${tab === k ? "border-b-2 border-brand-600 font-semibold text-brand-700 dark:text-brand-300" : "text-slate-500"}`}
          >
            {t(`lab.gitRepo.tab.${k}`)}
          </button>
        ))}
      </div>
      {tab === "files" && (
        <FilesTab token={token} repo={repo} refs={refs} gitRef={ref} isBranch={isBranch} onChanged={loadRefs} />
      )}
      {tab === "history" && <HistoryTab token={token} repo={repo} gitRef={ref} />}
      {tab === "branches" && <BranchesTab token={token} repo={repo} refs={refs} onChanged={loadRefs} />}
    </div>
  );
}

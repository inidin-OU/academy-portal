"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { GitRepoView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { GitRepoBrowser } from "@/components/lab/git-repo";
import { ErrorText } from "@/components/ui";

/** One of the person's repositories in the portal (ADR 0203). */
export default function GitRepoPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [repo, setRepo] = useState<GitRepoView | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Translated when shown: the list can arrive before the language's texts are loaded.
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!session) return;
    api
      .gitRepos(session.token)
      .list()
      .then(
        (r) => {
          const found = r.repos.find((x) => x.id === id);
          if (found) setRepo(found);
          else setNotFound(true);
        },
        (e) => setError(errorText(e)),
      );
  }, [session, id, errorText]);

  return (
    <div className="min-w-0 space-y-4">
      <Link href="/lab" className="text-sm text-brand-600">
        ← {t("lab.title")}
      </Link>
      {repo && (
        <div>
          <h1 className="font-mono text-2xl font-semibold tracking-tight break-all">{repo.name}</h1>
          {repo.description && <p className="mt-1 text-sm text-slate-500">{repo.description}</p>}
        </div>
      )}
      <ErrorText error={notFound ? t("lab.gitRepo.notFound") : error} />
      {session && repo && <GitRepoBrowser token={session.token} repo={repo} />}
    </div>
  );
}

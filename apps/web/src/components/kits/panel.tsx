"use client";

/** The topic kits of an organisation's course studio (ADR 0245): the list of topics and the open topic. */
import { Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import type { KitTopicSummary } from "@academy/contracts";
import { useCallback, useEffect, useState } from "react";
import { NewTopicButton } from "../course-studio/create-topic";
import { MoreText } from "../more-text";
import { TopicDetail } from "./topic";

/**
 * The topic kits of an organisation's course studio (ADR 0245), where its trainers build its own
 * topics on its AI, internal or public.
 */
export function KitsPanel({ token, canWrite, canReview }: { token: string; canWrite: boolean; canReview: boolean }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [topics, setTopics] = useState<KitTopicSummary[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [archived, setArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.topicKits.list(token).then(
      (r) => (setTopics(r.topics), setError(null)),
      (e) => setError(errorText(e)),
    );
    // errorText is recreated each render.
  }, [token, errorText]);
  useEffect(load, [load]);

  if (open)
    return (
      <TopicDetail
        token={token}
        id={open}
        canWrite={canWrite}
        canReview={canReview}
        onBack={() => (setOpen(null), load())}
      />
    );
  if (!topics)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const away = topics.filter((x) => x.archivedAt).length;
  // The archive is shown while it has something; restoring or deleting the last one leads back.
  const inArchive = archived && away > 0;
  const shown = topics.filter((x) => !!x.archivedAt === inArchive);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <MoreText text={t("kits.org.intro")} className="min-w-0 max-w-3xl flex-1 text-sm text-slate-500" />
        {canWrite && !inArchive && <NewTopicButton token={token} onCreated={(id) => setOpen(id)} />}
      </div>
      <ErrorText error={error} />
      {away > 0 && (
        <Button type="button" variant="ghost" onClick={() => setArchived(!inArchive)}>
          {inArchive ? t("kits.archive.showActive") : t("kits.archive.showArchived", { count: away })}
        </Button>
      )}
      {shown.length === 0 ? (
        <p className="text-sm text-slate-500">{t("kits.empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-4">{t("kits.columns.title")}</th>
                <th className="py-2 pr-4">{t("kits.columns.runtime")}</th>
                <th className="py-2 pr-4">{t("kits.columns.competencies")}</th>
                <th className="py-2 pr-4">{t("kits.columns.blocks")}</th>
                <th className="py-2 pr-4">{t("kits.columns.approved")}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((topic) => (
                <tr key={topic.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-4">
                    <button
                      type="button"
                      className="font-medium text-brand-600 hover:underline"
                      onClick={() => setOpen(topic.id)}
                    >
                      {topic.title}
                    </button>
                    <div className="text-xs text-slate-500">
                      {topic.key}
                      {topic.workPath !== "public" && ` · ${t(`kits.org.paths.${topic.workPath}`)}`}
                    </div>
                  </td>
                  <td className="py-2 pr-4">
                    {[
                      topic.labLanguage,
                      topic.runtimeVersion,
                      topic.targetLanguage && `${topic.targetLanguage} ${topic.cefr ?? ""}`.trim(),
                    ]
                      .filter(Boolean)
                      .join(" ") || "–"}
                  </td>
                  <td className="py-2 pr-4">{topic.competencies}</td>
                  <td className="py-2 pr-4">{topic.blocks}</td>
                  <td className="py-2 pr-4">{topic.approvedBlocks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

"use client";

/**
 * The list of uploads with their state: all of them for administrators, a trainer's own otherwise.
 * Administrators delete any, a trainer only one that is held.
 */

import { useCallback, useEffect, useState } from "react";
import { ANALYSIS_ONLY_DAYS, type KnowledgeUploadView } from "@academy/contracts";
import { Button, ErrorText } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { MoreText } from "@/components/more-text";
import { UploadState, day } from "../upload-state";

/** The uploads with path, area, kind, uploader and dates; loaded again whenever `refresh` changes. */
export function UploadsList({ token, admin, refresh }: { token: string; admin: boolean; refresh: number }) {
  const { t, formatAt } = useI18n();
  const errorText = useErrorText();
  const [items, setItems] = useState<KnowledgeUploadView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.knowledge.uploads(token, { mine: !admin }).then(
      (r) => setItems(r.uploads),
      (err) => setError(errorText(err)),
    );
    // errorText is recreated each render.
  }, [token, admin, errorText]);
  useEffect(load, [load, refresh]);

  async function remove(u: KnowledgeUploadView) {
    if (!(await askConfirm(t("knowledge.uploads.deleteConfirm", { name: u.title })))) return;
    try {
      await api.knowledge.deleteUpload(token, u.id);
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="space-y-2" data-testid="uploads-list">
      <h3 className="font-semibold">{admin ? t("knowledge.uploads.all") : t("knowledge.uploads.mine")}</h3>
      <MoreText
        text={t("knowledge.uploads.keepNotice", { days: ANALYSIS_ONLY_DAYS })}
        className="max-w-3xl text-xs text-slate-500"
      />
      <ErrorText error={error} />
      {!items ? (
        !error && <p className="text-sm text-slate-500">{t("knowledge.common.loading")}</p>
      ) : !items.length ? (
        <p className="text-sm text-slate-500">{t("knowledge.uploads.none")}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {items.map((u) => (
            <li
              key={u.id}
              className="flex flex-wrap items-center gap-2 border-b border-slate-100 py-1.5 dark:border-slate-800"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium" title={u.path}>
                  {u.path}
                </span>
                <span className="block text-xs text-slate-500">
                  {u.areaName} · {u.origin ? t(`knowledge.uploads.originShort.${u.origin}`) : ""} ·{" "}
                  {admin && u.uploadedBy ? `${u.uploadedBy} · ` : ""}
                  {day(formatAt, u.uploadedAt)}
                  {u.expiresAt
                    ? ` · ${t(u.held ? "knowledge.uploads.heldUntil" : "knowledge.uploads.deletedOn", { date: day(formatAt, u.expiresAt) })}`
                    : ""}
                </span>
              </span>
              <UploadState upload={u} />
              {(admin || u.held) && (
                <Button type="button" variant="secondary" className="py-1 text-xs" onClick={() => void remove(u)}>
                  {t("knowledge.common.delete")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

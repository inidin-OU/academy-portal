"use client";

import { useCallback, useEffect, useState } from "react";
import type { TrashItemView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useFeedback } from "@/components/admin";
import { askConfirm } from "@/components/dialogs";
import { Badge, Button, Card } from "@/components/ui";

/**
 * The trash (ADR 0325): what was deleted, who deleted it, when, the days left, with Restore and
 * Delete now. `mine`: the person's own (30 days); `organisation`: the administrators' view of the
 * organisation's content (60 days).
 */
export function TrashList({ token, which }: { token: string; which: "mine" | "organisation" }) {
  const { t, dateTime } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [items, setItems] = useState<TrashItemView[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    const list = which === "mine" ? await api.trash.mine(token) : await api.trash.organisation(token);
    setItems(list.items);
  }, [token, which]);
  useEffect(() => {
    void quiet(load);
  }, [quiet, load]);

  const title = (item: TrashItemView) => item.title.trim() || t("trash.untitled");
  const act = (item: TrashItemView, action: "restore" | "delete") => {
    setBusy(item.id);
    void run(async () => {
      if (action === "delete") {
        if (!(await askConfirm(t("trash.confirmDelete", { title: title(item) }), { confirm: t("trash.deleteNow") })))
          return;
        await api.trash.deleteNow(token, item.id);
        await load();
        return t("trash.deleted", { title: title(item) });
      }
      await api.trash.restore(token, item.id);
      await load();
      return t("trash.restored", { title: title(item) });
    }).finally(() => setBusy(null));
  };

  return (
    <div className="space-y-4">
      {view}
      {!items ? (
        <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : items.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-500">{t("trash.empty")}</p>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm" data-testid="trash-list">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-700">
              <tr>
                <th className="px-4 py-2 font-medium">{t("trash.what")}</th>
                <th className="px-4 py-2 font-medium">{t("trash.deletedBy")}</th>
                <th className="px-4 py-2 font-medium">{t("trash.deletedAt")}</th>
                <th className="px-4 py-2 font-medium">{t("trash.left")}</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-2">
                    <div className="font-medium">{title(item)}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      {t(`trash.kinds.${item.kind}`)}
                      {which === "mine" && (
                        <Badge>
                          {t(item.scope === "organisation" ? "trash.organisationScope" : "trash.personalScope")}
                        </Badge>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    {item.deletedByMe ? t("trash.you") : (item.deletedBy ?? t("trash.unknown"))}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2">{dateTime(item.deletedAt)}</td>
                  <td className="whitespace-nowrap px-4 py-2" title={dateTime(item.restoreUntil)}>
                    {item.daysLeft <= 3 ? (
                      <Badge tone="amber">{t("trash.daysLeft", { count: item.daysLeft })}</Badge>
                    ) : (
                      t("trash.daysLeft", { count: item.daysLeft })
                    )}
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        className="px-2 py-1 text-xs"
                        disabled={busy === item.id}
                        onClick={() => act(item, "restore")}
                      >
                        {t("trash.restore")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="px-2 py-1 text-xs text-rose-700 dark:text-rose-300"
                        disabled={busy === item.id}
                        onClick={() => act(item, "delete")}
                      >
                        {t("trash.deleteNow")}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

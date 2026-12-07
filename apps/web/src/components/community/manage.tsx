"use client";

/** Reports and managing the community. */
import { NewAreaButton } from "@/components/community-mod/new-area";
import { ResolveReport } from "@/components/community-mod/resolve-report";
import { Fold } from "@/components/fold";
import { Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { CommunityBoard, CommunityReport } from "@academy/contracts";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type Run, useRun } from "./common";

export function Reports({
  token,
  onDone,
  onOpen,
}: {
  token: string;
  onDone: () => void;
  onOpen: (topic: string, area: string) => void;
}) {
  const { t } = useI18n();
  const { run, busy, error } = useRun();
  const [reports, setReports] = useState<CommunityReport[] | null>(null);
  const load = useCallback(async () => setReports((await api.community.reports(token)).reports), [token]);
  useEffect(() => {
    void run(load);
  }, [run, load]);
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">{t("community.reportsTitle")}</h2>
      <ErrorText error={error} />
      {reports && reports.length === 0 && (
        <Card>
          <p className="text-sm text-slate-500">{t("community.noReports")}</p>
        </Card>
      )}
      {reports?.map((r) => (
        <Card key={r.id} className="space-y-2">
          <p className="text-sm text-slate-500">
            {r.areaTitle} ·{" "}
            <button type="button" className="text-brand-600" onClick={() => onOpen(r.topicId, r.areaId)}>
              {r.topicTitle}
            </button>
          </p>
          <p className="text-sm">
            <span className="font-medium">{r.author.name}</span>:{" "}
            <span className="whitespace-pre-wrap break-words">{r.body.slice(0, 600)}</span>
          </p>
          <p className="text-sm text-amber-700 dark:text-amber-300">
            {t("community.reportBy", { name: r.reporter, reason: r.reason })}
          </p>
          <ResolveReport
            busy={busy}
            onResolve={async (outcome, why) => {
              await api.community.resolve(token, r.id, outcome, why);
              await run(load);
              onDone();
            }}
          />
        </Card>
      ))}
    </section>
  );
}

/** What this person may set up: the organisation's areas and settings, their classes' areas (public areas are the console's, ADR 0450). */
export function Manage({
  token,
  board,
  onChanged,
  busy,
  run,
}: {
  token: string;
  board: CommunityBoard;
  onChanged: () => void;
  busy: boolean;
  run: Run;
}) {
  const { t } = useI18n();
  const kinds = useMemo(() => (board.manage.organisation ? ["organisation" as const] : []), [board.manage]);
  const editable = board.areas.filter((a) => a.canModerate && a.kind !== "general" && a.kind !== "creative");
  if (!kinds.length && !board.manage.classes.length && !editable.length) return null;
  return (
    <Card className="space-y-3">
      <h2 className="text-sm font-semibold">{t("community.manage")}</h2>
      {board.manage.organisation && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={board.manage.translate}
            disabled={busy}
            onChange={(e) =>
              void run(async () => {
                await api.community.settings(token, { translate: e.target.checked });
                onChanged();
              })
            }
          />
          <span>
            {t("community.allowTranslate")}
            <span className="block text-xs text-slate-500">{t("community.allowTranslateHint")}</span>
          </span>
        </label>
      )}
      {board.manage.classes.map((c) => (
        <Button
          key={c.id}
          variant="secondary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await api.community.createArea(token, { kind: "class", classId: c.id, title: c.name });
              onChanged();
            })
          }
        >
          {t("community.classArea", { name: c.name })}
        </Button>
      ))}
      {kinds.length > 0 && <NewAreaButton token={token} kinds={kinds} disabled={busy} onCreated={onChanged} />}
      {editable.length > 0 && (
        <Fold title={t("community.editAreas")} count={editable.length}>
          <ul className="space-y-1">
            {editable.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="min-w-0 break-words">{a.title}</span>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await api.community.updateArea(token, a.id, { archived: !a.archived });
                      onChanged();
                    })
                  }
                >
                  {t(a.archived ? "community.unarchive" : "community.archive")}
                </Button>
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </Card>
  );
}

/** On a class page: its discussion area, or (for its trainers) the button that makes it. */

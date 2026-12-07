"use client";

import { useEffect, useState } from "react";
import type { HrField, HrRunItemView, HrRunView } from "@academy/contracts";
import { Badge, Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** Runs shown at first; "Show more" brings the next ones. */
const PAGE = 10;

function RunItems({ token, run }: { token: string; run: HrRunView }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [items, setItems] = useState<HrRunItemView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.hr.items(token, run.id).then(
      (r) => setItems(r.items.filter((i) => i.action !== "unchanged")),
      (e) => setError(errorText(e)),
    );
  }, [token, run.id, errorText]);
  return (
    <div className="space-y-1">
      {items && items.length === 0 && <p className="text-sm text-slate-500">{t("admin.hr.nothingToDo")}</p>}
      {items && items.length > 0 && (
        <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
          {items.map((i) => (
            <li key={`${i.externalId}-${i.action}`} className="flex flex-wrap gap-x-3 py-1">
              <Badge tone={i.action === "error" ? "amber" : i.action === "deactivate" ? "amber" : "slate"}>
                {t(`admin.hr.actions.${i.action}`)}
              </Badge>
              <span className="min-w-0 flex-1 break-all">{i.email ?? i.externalId}</span>
              <span className="text-xs text-slate-500">
                {i.fields.map((f) => t(`admin.hr.fields.${f as HrField}`)).join(", ")}
                {i.message ? ` ${t(`admin.hr.messages.${i.message as "left"}`)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      <ErrorText error={error} />
    </div>
  );
}

/** The HR runs, newest first: one line each, a click shows what it changed; the first ten, then "Show more". */
export function HrRuns({
  token,
  runs,
  open,
  onOpen,
}: {
  token: string;
  runs: HrRunView[];
  open: string | null;
  onOpen: (id: string | null) => void;
}) {
  const { t, maybe, dateTime } = useI18n();
  const [limit, setLimit] = useState(PAGE);
  if (runs.length === 0) return null;
  // A run opened from above (a preview just made) stays visible even past the limit.
  const shown = runs.filter((r, i) => i < limit || r.id === open);
  return (
    <div className="space-y-2">
      <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800" data-testid="hr-runs">
        {shown.map((r) => (
          <li key={r.id} className="space-y-2 py-2">
            {!!r.counts.suppressed && (
              <p className="text-xs text-slate-500">{t("admin.hr.suppressed", { count: r.counts.suppressed })}</p>
            )}
            <button
              type="button"
              className="flex w-full flex-wrap items-center gap-x-3 text-left"
              onClick={() => onOpen(open === r.id ? null : r.id)}
            >
              <Badge tone={r.status === "succeeded" ? "green" : r.status === "failed" ? "amber" : "slate"}>
                {t(`admin.hr.modes.${r.mode}`)}
              </Badge>
              <span className="text-xs text-slate-500">
                {dateTime(r.startedAt)} · {t(`admin.hr.triggers.${r.trigger}`)}
              </span>
              <span className="min-w-0 flex-1 text-xs">
                {(r.errorCode ? maybe(`errors.${r.errorCode}`, { detail: r.error ?? "" }) : null) ??
                  r.error ??
                  t("admin.hr.counts", {
                    people: r.counts.people ?? 0,
                    create: r.counts.create ?? 0,
                    update: r.counts.update ?? 0,
                    deactivate: r.counts.deactivate ?? 0,
                    error: r.counts.error ?? 0,
                  })}
              </span>
            </button>
            {open === r.id && r.status !== "running" && <RunItems token={token} run={r} />}
          </li>
        ))}
      </ul>
      {runs.length > limit && (
        <Button variant="ghost" onClick={() => setLimit((n) => n + PAGE)} data-testid="hr-runs-more">
          {t("admin.hr.runsMore", { count: runs.length - limit })}
        </Button>
      )}
    </div>
  );
}

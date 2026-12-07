"use client";
/**
 * The retention page's views without state (`page.tsx` holds it): the preview's table of what a rule would delete,
 * a legal hold with its release step, and the table of past deletion runs.
 */
import type { ReactNode } from "react";
import { RetentionCategory, type RetentionPreview, type RetentionState } from "@academy/contracts";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

type I18n = ReturnType<typeof useI18n>;

/** The preview's table: per category what is eligible, what is protected, and whether a hold keeps it. */
export function previewTable(t: I18n["t"], preview: RetentionPreview, number: I18n["number"]): ReactNode {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="p-2">{t("retention.category")}</th>
            <th className="p-2">{t("retention.eligible")}</th>
            <th className="p-2">{t("retention.protected")}</th>
            <th className="p-2">{t("retention.hold")}</th>
          </tr>
        </thead>
        <tbody>
          {preview.categories.map((row) => (
            <tr className="border-t" key={row.category}>
              <td className="p-2">{t(`retention.categories.${row.category}`)}</td>
              <td className="p-2">{number(row.eligible)}</td>
              <td className="p-2">{number(row.protected)}</td>
              <td className="p-2">{row.held ? t("retention.held") : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The past deletion runs: when, and how many were deleted per category. */
export function runsTable(
  t: I18n["t"],
  runs: RetentionState["runs"],
  dateTime: I18n["dateTime"],
  number: I18n["number"],
): ReactNode {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="p-2">{t("retention.date")}</th>
            {RetentionCategory.options.map((key) => (
              <th className="p-2" key={key}>
                {t(`retention.categories.${key}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {runs.map((row) => (
            <tr className="border-t" key={row.id}>
              <td className="p-2">{dateTime(row.startedAt)}</td>
              {RetentionCategory.options.map((key) => (
                <td className="p-2" key={key}>
                  {number(row.counts[key] ?? 0)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What a legal hold's row needs: the texts, the busy state, which hold is being released, and releasing it. */
export type HoldContext = {
  t: I18n["t"];
  dateTime: I18n["dateTime"];
  busy: boolean;
  /** The id of the hold whose release is being confirmed, or "". */
  release: string;
  setRelease: (id: string) => void;
  /** Releases the hold for good (after the warning). */
  confirmRelease: (id: string) => void;
};

/** A legal hold: what it covers, since when and why; released, being released (warning), or a release button. */
export function holdElement(h: RetentionState["holds"][number], ctx: HoldContext): ReactNode {
  const { t, dateTime, busy, release, setRelease, confirmRelease } = ctx;
  return (
    <div className="space-y-2 border-t pt-3" key={h.id}>
      <p className="font-medium">
        {h.category ? t(`retention.categories.${h.category}`) : t("retention.all")} · {dateTime(h.createdAt)}
      </p>
      <p className="whitespace-pre-wrap break-words">{h.reason}</p>
      {h.releasedAt ? (
        <p className="text-sm text-slate-500">{t("retention.released", { date: dateTime(h.releasedAt) })}</p>
      ) : release === h.id ? (
        <div className="space-y-2">
          <p>{t("retention.releaseWarning")}</p>
          <Button disabled={busy} onClick={() => confirmRelease(h.id)}>
            {t("retention.confirmRelease")}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => setRelease("")}>
            {t("retention.cancel")}
          </Button>
        </div>
      ) : (
        <Button variant="secondary" disabled={busy} onClick={() => setRelease(h.id)}>
          {t("retention.release")}
        </Button>
      )}
    </div>
  );
}

"use client";
/**
 * The import of training history for administrators: template and mapping downloads, the CSV as a file or text, a
 * dry run with a row-by-row preview, then applying it. Its own part so the evidence page keeps the state.
 */
import type { EvidenceImportResult, EvidenceOptions } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { saveBlob } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { Button, Card, Field, Input, Textarea } from "@/components/ui";
import { Explain } from "@/components/steps";
import { cell, columns } from "./shared";

/** The import panel; `importRows(true)` previews, `importRows(false)` applies. */
export function EvidenceImport({
  options,
  busy,
  perform,
  setError,
  csvSource,
  setCsvSource,
  csvText,
  setCsvText,
  preview,
  setPreview,
  importRows,
}: {
  options: EvidenceOptions;
  busy: boolean;
  perform: (fn: () => Promise<string | void>) => void;
  setError: (error: string | null) => void;
  csvSource: string;
  setCsvSource: (source: string) => void;
  csvText: string;
  setCsvText: (text: string) => void;
  preview: EvidenceImportResult | null;
  setPreview: (preview: EvidenceImportResult | null) => void;
  importRows: (dryRun: boolean) => void;
}) {
  const { t, maybe } = useI18n();
  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">{t("evidence.importTitle")}</h2>
      <Explain text={t("evidence.importHint")} />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() =>
            saveBlob(new Blob([toCsv([columns])], { type: "text/csv;charset=utf-8" }), "training-history-template.csv")
          }
        >
          {t("evidence.template")}
        </Button>
        <Button
          variant="secondary"
          onClick={() =>
            saveBlob(
              new Blob(
                [
                  toCsv([
                    ["requirementId", "courseId", "course", "team"],
                    ...options.requirements.map((r) =>
                      [r.id, r.courseId, r.course, r.team].map((s) => (/^[\s]*[=+@-]/.test(s) ? "'" + s : s)),
                    ),
                  ]),
                ],
                { type: "text/csv;charset=utf-8" },
              ),
              "training-assignments.csv",
            )
          }
        >
          {t("evidence.mapping")}
        </Button>
      </div>
      <Field label={t("evidence.source")}>
        <Input
          maxLength={120}
          value={csvSource}
          disabled={busy}
          onChange={(v) => {
            setCsvSource(v.target.value);
            setPreview(null);
          }}
        />
      </Field>
      <Field label={t("evidence.csvFile")}>
        <Input
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(v) => {
            const f = v.target.files?.[0];
            setPreview(null);
            setCsvText("");
            if (f)
              perform(async () => {
                if (f.size > 1024 * 1024) {
                  setError(t("evidence.csvInvalid"));
                  return;
                }
                setCsvText(await f.text());
              });
          }}
        />
      </Field>
      <Field label={t("evidence.csvText")}>
        <Textarea
          rows={5}
          value={csvText}
          disabled={busy}
          onChange={(v) => {
            setCsvText(v.target.value);
            setPreview(null);
          }}
        />
      </Field>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          disabled={busy || !csvSource.trim() || !csvText.trim()}
          onClick={() => importRows(true)}
        >
          {t("evidence.preview")}
        </Button>
        <Button
          disabled={busy || !preview?.dryRun || preview.rows.some((r) => r.error)}
          onClick={() => importRows(false)}
        >
          {t("evidence.apply")}
        </Button>
      </div>
      {preview && (
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={cell}>{t("evidence.row")}</th>
                <th className={cell}>{t("evidence.externalId")}</th>
                <th className={cell}>{t("evidence.result")}</th>
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((r) => (
                <tr key={r.row}>
                  <td className={cell}>{r.row}</td>
                  <td className={cell}>{r.externalId}</td>
                  <td className={cell}>
                    {r.error
                      ? (maybe(`evidence.errors.${r.error}`) ?? r.error)
                      : t(r.skipped ? "evidence.skipped" : preview.applied ? "evidence.imported" : "evidence.valid")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

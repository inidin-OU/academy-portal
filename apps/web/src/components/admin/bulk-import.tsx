"use client";

/** People: import from a spreadsheet. */
import { Fold } from "@/components/fold";
import { Badge, Button, ErrorText, Field, Select, Textarea } from "@/components/ui";
import { api, saveBlob } from "@/lib/api";
import { type PeopleSheet, readPeople, toCsv } from "@/lib/csv";
import { type Locale, LOCALE_NAMES, LOCALES, useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import type { BulkInviteResult, ClassSummary, PersonView } from "@academy/contracts";
import { useEffect, useState } from "react";
import { SpeechLimitHint } from "../speech-limit-hint";

// ── People: import from a spreadsheet ─────────────────────────────────────

type Outcome = BulkInviteResult["rows"][number]["outcome"];
const outcomeTone: Record<Outcome, "slate" | "green" | "amber" | "brand"> = {
  invite: "brand",
  invited: "green",
  existing: "slate",
  added_to_class: "green",
  invalid: "amber",
  duplicate: "amber",
  mail_failed: "amber",
};
const MAX_ROWS = 2000;

/** What a check or a sending found: the summary, a line per row, and sending or starting again. */
function ImportResult({
  result,
  sheet,
  sent,
  classId,
  busy,
  onSend,
  onAgain,
}: {
  result: BulkInviteResult;
  sheet: PeopleSheet;
  sent: boolean;
  classId: string;
  busy: boolean;
  onSend: () => void;
  onAgain: () => void;
}) {
  const { t } = useI18n();
  const label = (o: Outcome) =>
    !sent && o === "existing" && classId ? t("admin.import.outcomes.existingToClass") : t(`admin.import.outcomes.${o}`);
  const problem = (p?: string) =>
    p === "ageGroup" || p === "status"
      ? t(`age.import.${p}`)
      : p
        ? ["name", "email", "role"].includes(p)
          ? t(`admin.import.problems.${p as "name" | "email" | "role"}`)
          : t("admin.import.problems.other")
        : "";
  const s = result.summary;
  const canSend = !!s && (s.invite > 0 || (!!classId && s.existing > 0));
  const mailFailed = result?.rows.filter((r) => r.outcome === "mail_failed").length ?? 0;
  return (
    <div className="space-y-3">
      <p
        role="status"
        className={`rounded-lg px-3 py-2 text-sm ${
          sent
            ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
            : "bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-300"
        }`}
      >
        {[
          t(sent ? "admin.import.summary.invited" : "admin.import.summary.invite", { count: s.invite }),
          t(sent && classId ? "admin.import.summary.existingAdded" : "admin.import.summary.existing", {
            count: s.existing,
          }),
          t("admin.import.summary.invalid", { count: s.invalid }),
        ].join(" · ")}
      </p>
      {sent && mailFailed > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          {t("admin.import.mailFailed", { count: mailFailed })}
        </p>
      )}
      {!sent && s.invalid > 0 && (
        <p className="text-sm text-slate-600 dark:text-slate-400">{t("admin.import.fixHint")}</p>
      )}
      <div className="max-h-96 overflow-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="sticky top-0 bg-white text-xs text-slate-500 dark:bg-slate-900">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                {t("admin.import.colLine")}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t("admin.people.colName")}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t("admin.people.colEmail")}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t("admin.import.colResult")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {result.rows.map((r) => (
              <tr key={r.line}>
                <td className="px-3 py-2 text-slate-500 tabular-nums">{sheet.lines[r.line - 1] ?? r.line}</td>
                <td className="px-3 py-2 break-words">{r.name}</td>
                <td className="px-3 py-2 break-all">{r.email}</td>
                <td className="px-3 py-2">
                  <Badge tone={outcomeTone[r.outcome]}>{label(r.outcome)}</Badge>
                  {r.minor && (
                    <span className="ml-1">
                      <Badge tone="brand">{t("age.import.minor")}</Badge>
                    </span>
                  )}
                  {r.problem && (
                    <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-300">
                      {problem(r.problem)}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!sent ? (
        <Button type="button" disabled={busy || !canSend} onClick={onSend}>
          {busy ? t("admin.people.sending") : t("admin.import.send", { count: s.invite })}
        </Button>
      ) : (
        <Button type="button" variant="secondary" onClick={onAgain}>
          {t("admin.import.again")}
        </Button>
      )}
    </div>
  );
}

export function BulkImport({ token, onDone }: { token: string; onDone: () => void }) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [classId, setClassId] = useState("");
  const [mailLocale, setMailLocale] = useState<Locale>(locale);
  const [sheet, setSheet] = useState<PeopleSheet | null>(null);
  const [result, setResult] = useState<BulkInviteResult | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .classes(token)
      .then((r) => setClasses(r.classes))
      .catch(() => setClasses([]));
  }, [token]);

  // Any change to the list or options means the preview is out of date.
  const reset = () => {
    setResult(null);
    setSent(false);
    setError(null);
  };

  async function pickFile(file: File | undefined) {
    reset();
    if (!file) return;
    if (/\.(xlsx|xlsm|xls|ods|numbers)$/i.test(file.name)) {
      setFileName(null);
      setError(t("admin.import.notCsv"));
      return;
    }
    setFileName(file.name);
    setText(await file.text());
  }

  function downloadTemplate() {
    const c = t("admin.import.columns.name");
    const csv = toCsv(
      [
        [
          c,
          t("admin.import.columns.email"),
          t("admin.import.columns.role"),
          t("age.fields.age"),
          t("age.fields.engagement"),
        ],
        [t("admin.import.exampleName"), "alex@example.com", t("common.roles.student"), "16_17", "apprentice"],
        [
          t("admin.import.exampleName2"),
          "sam@example.com",
          `${t("common.roles.trainer")} + ${t("common.roles.mentor")}`,
          "18_plus",
          "employee",
        ],
      ],
      locale === "en" ? "," : ";",
    );
    saveBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${t("admin.import.templateFile")}.csv`);
  }

  async function submit(dryRun: boolean) {
    setError(null);
    const parsed = readPeople(text);
    if (!parsed.rows.length) return setError(t("admin.import.noRows"));
    if (parsed.rows.length > MAX_ROWS) return setError(t("admin.import.tooMany", { max: MAX_ROWS }));
    setBusy(true);
    try {
      const res = await api.bulkInvite(token, {
        rows: parsed.rows,
        classId: classId || undefined,
        locale: mailLocale,
        dryRun,
      });
      setSheet(parsed);
      setResult(res);
      setSent(!dryRun);
      if (!dryRun) onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4" aria-label={t("admin.import.title")}>
      <Fold title={t("admin.import.format")} meta={t("admin.import.formatMeta")}>
        <p className="text-sm text-slate-600 dark:text-slate-400">{t("admin.import.excel")}</p>
        <p className="text-sm text-slate-600 dark:text-slate-400">{t("age.import.columns")}</p>
        <Button type="button" variant="secondary" onClick={downloadTemplate}>
          {t("admin.import.template")}
        </Button>
      </Fold>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("admin.import.file")} hint={fileName ?? t("admin.import.fileHint")}>
          <input
            type="file"
            accept=".csv,.txt,.tsv,text/csv,text/plain,text/tab-separated-values"
            onChange={(e) => void pickFile(e.target.files?.[0])}
            className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-600 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-brand-700 dark:text-slate-300"
          />
        </Field>
        <Field label={t("admin.import.paste")} hint={t("admin.import.pasteHint")}>
          <Textarea
            rows={4}
            value={text}
            onChange={(e) => {
              reset();
              setFileName(null);
              setText(e.target.value);
            }}
            placeholder={t("admin.import.pastePlaceholder")}
            className="font-mono text-xs"
          />
        </Field>
        <Field label={t("admin.import.class")} hint={t("admin.import.classHint")}>
          <Select
            value={classId}
            onChange={(e) => {
              reset();
              setClassId(e.target.value);
            }}
          >
            <option value="">{t("admin.import.noClass")}</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("admin.people.emailLanguage")}>
          <Select
            value={mailLocale}
            onChange={(e) => {
              reset();
              setMailLocale(e.target.value as Locale);
            }}
          >
            {LOCALES.map((l) => (
              <option key={l} value={l}>
                {LOCALE_NAMES[l]}
              </option>
            ))}
          </Select>
        </Field>
        <SpeechLimitHint locale={mailLocale} audience="people" className="sm:col-span-2" />
      </div>
      <ErrorText error={error} />
      {!sent && (
        <Button
          type="button"
          variant={result ? "secondary" : "primary"}
          disabled={busy || !text.trim()}
          onClick={() => void submit(true)}
        >
          {busy && !result ? t("admin.import.checking") : t("admin.import.check")}
        </Button>
      )}
      {result && result.summary && sheet && (
        <ImportResult
          result={result}
          sheet={sheet}
          sent={sent}
          classId={classId}
          busy={busy}
          onSend={() => void submit(false)}
          onAgain={() => {
            reset();
            setText("");
            setFileName(null);
            setSheet(null);
          }}
        />
      )}
    </section>
  );
}

export type StatusFilter = "" | PersonView["status"];

/**
 * Administration → People → Staff (the example of a page to rebuild): search and
 * filters above one line per person; inviting and importing each open a window, and so does a
 * person, so the list stays where it was.
 */

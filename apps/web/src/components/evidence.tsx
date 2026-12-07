"use client";
/**
 * External training evidence (ADR 0135): the list with its filters, adding, the detail window with review and
 * credit, and the import for administrators. This file holds the state; the windows, the table, the import panel
 * and the CSV helpers are in `evidence/`.
 */
import { useCallback, useEffect, useState } from "react";
import type { EvidenceImportResult, EvidenceOptions, ExternalEvidence } from "@academy/contracts";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/api";
import { useFeedback } from "@/components/admin";
import { Button, Field, Select } from "@/components/ui";
import { Explain } from "@/components/steps";
import { TabBar, useTab } from "@/components/tabs";
import { AddEvidenceDialog } from "./evidence/add-dialog";
import { EvidenceDetail, type EvidenceDetailView } from "./evidence/detail-dialog";
import { EvidenceImport } from "./evidence/import-panel";
import { attachment, csvRows, emptyForm } from "./evidence/shared";
import { EvidenceTable } from "./evidence/table";

/** The page's parts for administrators (#list, #import). */
const PARTS = ["list", "import"] as const;

/** The options as the viewer may use them: on one's own page nobody acts as administrator. */
function ownView(loaded: EvidenceOptions | null, mine: boolean): EvidenceOptions | null {
  return loaded && mine ? { ...loaded, admin: false } : loaded;
}

/** Whether the list shows: always for non-administrators, for administrators on the list tab. */
function showsList(part: (typeof PARTS)[number], options: EvidenceOptions | null): boolean {
  return part === "list" || !options?.admin;
}

/**
 * External training evidence, by who looks (ADR 0135): one's own submissions under Lernen ("mine"),
 * reviewing the people one is responsible for and importing history under Personalentwicklung.
 */
export function EvidencePage({ mine }: { mine: boolean }) {
  const { session } = useAuth();
  return session ? <Evidence key={session.token} token={session.token} me={session.user.id} mine={mine} /> : null;
}
function Evidence({ token, me, mine }: { token: string; me: string; mine: boolean }) {
  const { t, locale } = useI18n();
  const date = (value: string) => new Date(value).toLocaleDateString(locale, { dateStyle: "medium", timeZone: "UTC" });
  const { run, quiet, view, setError } = useFeedback();
  const [loaded, setOptions] = useState<EvidenceOptions | null>(null);
  // One's own evidence is submitted like anyone's, also by HR.
  const options = ownView(loaded, mine);
  const [list, setList] = useState<ExternalEvidence[]>([]);
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState({ userId: mine ? me : "", status: "", offset: 0 });
  const [selected, setSelected] = useState<EvidenceDetailView | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [file, setFile] = useState<File | null>(null);
  const [fileVersion, setFileVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [part, setPart] = useTab(PARTS);
  const [reason, setReason] = useState("");
  const [recordId, setRecordId] = useState("");
  const [csvSource, setCsvSource] = useState("");
  const [csvText, setCsvText] = useState("");
  const [preview, setPreview] = useState<EvidenceImportResult | null>(null);
  const refresh = useCallback(async () => {
    const [o, l] = await Promise.all([
      api.evidence.options(token),
      api.evidence.list(token, { ...filters, offset: String(filters.offset) }),
    ]);
    setOptions(o);
    setList(l.evidence);
    setTotal(l.total);
  }, [token, filters]);
  useEffect(() => {
    let active = true;
    void quiet(async () => {
      const [o, l] = await Promise.all([
        api.evidence.options(token),
        api.evidence.list(token, { ...filters, offset: String(filters.offset) }),
      ]);
      if (active) {
        setOptions(o);
        setList(l.evidence);
        setTotal(l.total);
      }
    });
    return () => {
      active = false;
    };
  }, [token, filters, quiet]);
  const perform = (fn: () => Promise<string | void>) => {
    setBusy(true);
    void run(fn).finally(() => setBusy(false));
  };
  const open = (id: string) =>
    perform(async () => {
      setSelected(null);
      setReason("");
      setRecordId("");
      setSelected(await api.evidence.detail(token, id));
    });
  const readCsv = () => {
    const rows = csvRows(csvText);
    if (!rows) setError(t("evidence.csvInvalid"));
    return rows;
  };
  const importRows = (dryRun: boolean) =>
    perform(async () => {
      const rows = readCsv();
      if (!rows) return;
      const result = await api.evidence.import(token, { source: csvSource, rows, dryRun });
      setPreview(result);
      if (result.applied) {
        await refresh();
        return t("evidence.imported");
      }
    });
  const create = (options: EvidenceOptions) =>
    perform(async () => {
      if (file && file.size > 10 * 1024 * 1024) {
        setError(t("evidence.errors.proof_file_size"));
        return;
      }
      const result = await api.evidence.create(token, {
        title: form.title,
        provider: form.provider,
        completedOn: form.completedOn,
        validUntil: form.validUntil || null,
        passed: form.passed,
        score: form.score === "" ? null : Number(form.score) / 100,
        ...(options.admin ? { userId: form.userId || undefined, source: form.source } : {}),
        ...(file ? { file: await attachment(file) } : {}),
      });
      setSelected(result);
      setCreating(false);
      setForm(emptyForm);
      setFile(null);
      setFileVersion((v) => v + 1);
      setReason("");
      setRecordId("");
      await refresh();
      return t("evidence.saved");
    });
  const e = selected?.evidence;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{t(mine ? "evidence.mineTitle" : "evidence.title")}</h1>
        <Explain text={t(mine ? "evidence.mineIntro" : "evidence.intro")} className="mt-2" />
      </header>
      {options?.admin && (
        <TabBar
          tabs={PARTS.map((id) => ({ id, label: id === "list" ? t("evidence.title") : t("evidence.importTitle") }))}
          value={part}
          onChange={setPart}
          label={t("evidence.title")}
        />
      )}
      {!creating && !selected && view}
      {showsList(part, options) && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            {!mine && (
              <Field label={t("evidence.person")}>
                <Select
                  value={filters.userId}
                  onChange={(v) => {
                    setSelected(null);
                    setFilters({ ...filters, userId: v.target.value, offset: 0 });
                  }}
                >
                  <option value="">{t("evidence.all")}</option>
                  {options?.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.email}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label={t("evidence.status")}>
              <Select
                value={filters.status}
                onChange={(v) => {
                  setSelected(null);
                  setFilters({ ...filters, status: v.target.value, offset: 0 });
                }}
              >
                <option value="">{t("evidence.all")}</option>
                {(["submitted", "approved", "rejected"] as const).map((s) => (
                  <option key={s} value={s}>
                    {t(`evidence.${s}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Button disabled={busy || !options} onClick={() => setCreating(true)}>
              {t("evidence.add")}
            </Button>
            <Button disabled={busy} variant="secondary" onClick={() => perform(refresh)}>
              {t("evidence.refresh")}
            </Button>
          </div>
          {/* Adding evidence and a piece of evidence's details open in windows. */}
          <AddEvidenceDialog
            open={creating && !!options}
            close={() => setCreating(false)}
            view={view}
            options={options}
            form={form}
            setForm={setForm}
            fileVersion={fileVersion}
            setFile={setFile}
            busy={busy}
            create={create}
          />
          <EvidenceTable list={list} total={total} filters={filters} setFilters={setFilters} busy={busy} open={open} />
        </>
      )}
      {e && selected && (
        <EvidenceDetail
          token={token}
          selected={selected}
          setSelected={setSelected}
          options={options}
          view={view}
          busy={busy}
          perform={perform}
          refresh={refresh}
          reason={reason}
          setReason={setReason}
          recordId={recordId}
          setRecordId={setRecordId}
          date={date}
        />
      )}
      {options?.admin && part === "import" && (
        <EvidenceImport
          options={options}
          busy={busy}
          perform={perform}
          setError={setError}
          csvSource={csvSource}
          setCsvSource={setCsvSource}
          csvText={csvText}
          setCsvText={setCsvText}
          preview={preview}
          setPreview={setPreview}
          importRows={importRows}
        />
      )}
    </div>
  );
}

"use client";
/** Admin → Integrations, HR evidence: which completed trainings go back to the HR system, and how they fared. */

import { useCallback, useEffect, useState } from "react";
import type { HrEvidenceTargets, HrEvidenceView, SaveHrEvidenceRequest } from "@academy/contracts";
import { Badge, Button, Card, Field, Input, Select } from "@/components/ui";
import { useFeedback } from "@/components/admin";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { MoreHelp } from "@/components/more-help";

type Form = Required<{ [K in keyof SaveHrEvidenceRequest]: Exclude<SaveHrEvidenceRequest[K], undefined> }>;
const empty: Form = {
  enabled: false,
  pdf: true,
  mandatoryOnly: false,
  personioCategoryId: null,
  hibobTableId: null,
  hibobColumns: null,
  factorialAuthorEmail: null,
};
const COLUMNS = ["course", "completedAt", "validUntil", "score"] as const;

/** Personio and HiBob need a target picked in the HR system (a document category, a table). */
function needsTargetsOf(kind: HrEvidenceView["kind"] | undefined): boolean {
  return kind === "personio" || kind === "hibob";
}

/** The sent / pending / failed badges above the item list. */
function countsElement(t: ReturnType<typeof useI18n>["t"], counts: HrEvidenceView["counts"]) {
  return (
    <p className="flex flex-wrap gap-2">
      <Badge tone="green">{t("admin.hrEvidence.sent", { n: counts.sent })}</Badge>
      <Badge>{t("admin.hrEvidence.pending", { n: counts.pending })}</Badge>
      {counts.failed > 0 && <Badge tone="amber">{t("admin.hrEvidence.failed", { n: counts.failed })}</Badge>}
    </p>
  );
}

/** Admin → Integrations: completed trainings back to the HR system (ADR 0074). */
export function HrEvidencePanel({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const { run, view } = useFeedback();
  const [evidence, setEvidence] = useState<HrEvidenceView | null>(null);
  const [form, setForm] = useState<Form>(empty);
  const [targets, setTargets] = useState<HrEvidenceTargets | null>(null);
  const show = useCallback((e: HrEvidenceView) => {
    setEvidence(e);
    if (e.settings) {
      const { since: _since, ...saved } = e.settings;
      setForm({ ...empty, ...saved });
    }
  }, []);
  useEffect(() => {
    void run(async () => show((await api.hr.evidence(token)).evidence));
  }, [run, token, show]);
  const kind = evidence?.kind;
  const needsTargets = needsTargetsOf(kind);
  useEffect(() => {
    if (needsTargets && form.enabled && !targets)
      void run(async () => setTargets((await api.hr.evidenceTargets(token)).targets));
  }, [needsTargets, form.enabled, targets, run, token]);
  if (!evidence?.supported) return null;
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const table = targets?.tables.find((x) => x.id === form.hibobTableId);
  const columns = form.hibobColumns ?? { course: "", completedAt: "", validUntil: null, score: null };
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{t("admin.hrEvidence.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">
          {t(`admin.hrEvidence.intro.${kind!}` as "admin.hrEvidence.intro.personio")}
        </p>
        <MoreHelp to="hr-evidence" />
      </div>
      {view}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            show((await api.hr.saveEvidence(token, form)).evidence);
            return t("admin.hrEvidence.saved");
          });
        }}
      >
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          {t("admin.hrEvidence.enabled")}
        </label>
        {form.enabled && (
          <div className="space-y-3 pl-6">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.pdf}
                disabled={kind === "personio"}
                onChange={(e) => set({ pdf: e.target.checked })}
              />
              {t("admin.hrEvidence.pdf")}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.mandatoryOnly}
                onChange={(e) => set({ mandatoryOnly: e.target.checked })}
              />
              {t("admin.hrEvidence.mandatoryOnly")}
            </label>
            {kind === "personio" && (
              <Field label={t("admin.hrEvidence.category")}>
                <Select
                  required
                  value={form.personioCategoryId ?? ""}
                  onChange={(e) => set({ personioCategoryId: e.target.value || null, pdf: true })}
                >
                  <option value="">{t("admin.hrEvidence.choose")}</option>
                  {targets?.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {kind === "hibob" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("admin.hrEvidence.table")}>
                  <Select
                    required
                    value={form.hibobTableId ?? ""}
                    onChange={(e) => set({ hibobTableId: e.target.value || null, hibobColumns: null })}
                  >
                    <option value="">{t("admin.hrEvidence.choose")}</option>
                    {targets?.tables.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                {table &&
                  COLUMNS.map((col) => (
                    <Field key={col} label={t(`admin.hrEvidence.columns.${col}`)}>
                      <Select
                        required={col === "course" || col === "completedAt"}
                        value={columns[col] ?? ""}
                        onChange={(e) =>
                          set({
                            hibobColumns: {
                              ...columns,
                              [col]: e.target.value || (col === "course" || col === "completedAt" ? "" : null),
                            },
                          })
                        }
                      >
                        <option value="">
                          {t(
                            col === "course" || col === "completedAt"
                              ? "admin.hrEvidence.choose"
                              : "admin.hrEvidence.none",
                          )}
                        </option>
                        {table.columns.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  ))}
              </div>
            )}
            {kind === "factorial" && (
              <Field label={t("admin.hrEvidence.author")} hint={t("admin.hrEvidence.authorHint")}>
                <Input
                  type="email"
                  value={form.factorialAuthorEmail ?? ""}
                  onChange={(e) => set({ factorialAuthorEmail: e.target.value.trim() || null })}
                />
              </Field>
            )}
          </div>
        )}
        <Button type="submit">{t("common.save")}</Button>
      </form>
      {evidence.settings?.enabled && (
        <div className="space-y-2 text-sm">
          {countsElement(t, evidence.counts)}
          <p className="text-xs text-slate-500">{t("admin.hrEvidence.since", { date: evidence.settings.since })}</p>
          {evidence.items.length > 0 && (
            <ul className="divide-y divide-slate-100 rounded border border-slate-200">
              {evidence.items.map((i) => (
                <li key={i.recordId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div>
                    <p>
                      {i.person} · {i.course} · {dateTime(i.completedAt)}
                    </p>
                    {i.error && <p className="text-xs text-amber-700">{i.error}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={i.status === "sent" ? "green" : i.status === "failed" ? "amber" : "slate"}>
                      {t(`admin.hrEvidence.status.${i.status}`)}
                    </Badge>
                    {i.status !== "sent" && i.error && (
                      <Button
                        variant="ghost"
                        onClick={() =>
                          void run(async () => show((await api.hr.retryEvidence(token, i.recordId)).evidence))
                        }
                      >
                        {t("admin.hrEvidence.retry")}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

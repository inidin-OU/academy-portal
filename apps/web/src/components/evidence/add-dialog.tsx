"use client";
/**
 * The window to add a piece of external training evidence: the person (for administrators), the training, dates,
 * result, source and proof file. Its own part so the evidence page keeps the state and the saving.
 */
import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { EvidenceOptions } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Button, Field, Input, Select } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import type { EvidenceForm } from "./shared";

/** The add window; `create` saves what the form holds, `view` shows the page's messages inside it. */
export function AddEvidenceDialog({
  open,
  close,
  view,
  options,
  form,
  setForm,
  fileVersion,
  setFile,
  busy,
  create,
}: {
  open: boolean;
  close: () => void;
  view: ReactNode;
  options: EvidenceOptions | null;
  form: EvidenceForm;
  setForm: Dispatch<SetStateAction<EvidenceForm>>;
  fileVersion: number;
  setFile: (file: File | null) => void;
  busy: boolean;
  create: (options: EvidenceOptions) => void;
}) {
  const { t, today } = useI18n();
  return (
    <FormDialog open={open} onClose={close} size="lg" title={t("evidence.add")}>
      {view}
      {options && (
        <form
          className="space-y-4"
          onSubmit={(ev) => {
            ev.preventDefault();
            create(options);
          }}
        >
          <h2 className="text-lg font-semibold">{t("evidence.add")}</h2>
          <p className="text-sm text-slate-500">{t(options.admin ? "evidence.adminHint" : "evidence.submitHint")}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {options.admin && (
              <Field label={t("evidence.person")}>
                <Select required value={form.userId} onChange={(v) => setForm({ ...form, userId: v.target.value })}>
                  <option value="">{t("evidence.choose")}</option>
                  {options.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.email}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label={t("evidence.training")}>
              <Input
                required
                maxLength={240}
                value={form.title}
                onChange={(v) => setForm({ ...form, title: v.target.value })}
              />
            </Field>
            <Field label={t("evidence.provider")}>
              <Input
                required
                maxLength={240}
                value={form.provider}
                onChange={(v) => setForm({ ...form, provider: v.target.value })}
              />
            </Field>
            <Field label={t("evidence.completedOn")}>
              <Input
                required
                type="date"
                max={today()}
                value={form.completedOn}
                onChange={(v) => setForm({ ...form, completedOn: v.target.value })}
              />
            </Field>
            <Field label={t("evidence.validUntil")} hint={t("evidence.validityHint")}>
              <Input
                type="date"
                min={form.completedOn}
                value={form.validUntil}
                onChange={(v) => setForm({ ...form, validUntil: v.target.value })}
              />
            </Field>
            <Field label={t("evidence.score")}>
              <Input
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={form.score}
                onChange={(v) => setForm({ ...form, score: v.target.value })}
              />
            </Field>
            <Field label={t("evidence.result")}>
              <Select
                value={String(form.passed)}
                onChange={(v) => setForm({ ...form, passed: v.target.value === "true" })}
              >
                <option value="true">{t("evidence.passed")}</option>
                <option value="false">{t("evidence.failed")}</option>
              </Select>
            </Field>
            {options.admin && (
              <Field label={t("evidence.source")}>
                <Input
                  required
                  maxLength={120}
                  value={form.source}
                  onChange={(v) => setForm({ ...form, source: v.target.value })}
                />
              </Field>
            )}
            <Field label={t("evidence.file")} hint={t("evidence.fileHint")}>
              <Input
                key={fileVersion}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                required={!options.admin}
                onChange={(v) => setFile(v.target.files?.[0] ?? null)}
              />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button disabled={busy}>{t(options.admin ? "common.save" : "evidence.submit")}</Button>
            <Button type="button" variant="secondary" onClick={close}>
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}

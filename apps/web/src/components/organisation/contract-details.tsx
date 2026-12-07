"use client";
import { useState, type FormEvent } from "react";
import type { OrganisationContractsView } from "@academy/contracts";
import { api } from "@/lib/api";
import type { ContractDraft, ContractForm } from "@/lib/contract-draft";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { Fact, Facts } from "@/components/kit-views";
import { FormDialog, useDialog } from "@/components/form-dialog";

type SetDraft = (patch: Partial<ContractDraft>) => void;

/**
 * Admin → Organisation → Contracts → Contract details: what goes into both contracts. Once saved they
 * show as facts and "Edit details" opens a window. Until then the form stays in the page, because
 * accepting a contract needs them saved first.
 */
export function ContractDetailsPart({
  token,
  view,
  form,
  setForm,
  onSaved,
}: {
  token: string;
  view: OrganisationContractsView;
  form: ContractForm;
  setForm: (update: (f: ContractForm | null) => ContractForm | null) => void;
  onSaved: (v: OrganisationContractsView) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const editing = useDialog();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const set: SetDraft = (patch) => setForm((f) => f && { ...f, draft: { ...f.draft, ...patch } });
  const dirty = JSON.stringify(form.draft) !== JSON.stringify(form.base);

  const save = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      onSaved(await api.saveContractDetails(token, form.draft));
      setNotice(t("admin.contracts.saved"));
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const status = notice && (
    <span role="status" className="text-sm text-teal-700">
      {notice}
    </span>
  );
  const heading = (hint: string) => (
    <div>
      <h3 className="font-semibold">{t("admin.contracts.detailsTitle")}</h3>
      <p className="mt-0.5 text-sm text-slate-500">{hint}</p>
    </div>
  );

  if (!view.saved)
    return (
      <Card>
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void save();
          }}
          className="space-y-4"
          data-testid="contract-details-form"
        >
          {heading(t("admin.contracts.suggested"))}
          <ContractDetailsFields draft={form.draft} set={set} />
          <ErrorText error={error} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy}>
              {t("admin.contracts.save")}
            </Button>
            {status}
          </div>
        </form>
      </Card>
    );

  return (
    <Card className="space-y-4" data-testid="contract-details">
      <div className="flex flex-wrap items-start justify-between gap-3">
        {heading(t("admin.contracts.detailsHint"))}
        <Button variant="secondary" onClick={() => editing.show()}>
          {t("admin.contracts.editDetails")}
        </Button>
      </div>
      {status}
      <DetailsFacts draft={form.base} />
      <FormDialog
        open={editing.open}
        onClose={() => {
          setError(null);
          setForm((f) => f && { ...f, draft: f.base });
          editing.hide();
        }}
        size="lg"
        title={t("admin.contracts.detailsTitle")}
        intro={t("admin.contracts.detailsHint")}
        onSubmit={save}
        submitLabel={t("admin.contracts.save")}
        busy={busy}
        error={error}
        dirty={dirty}
        testId="contract-details-dialog"
      >
        <ContractDetailsFields draft={form.draft} set={set} />
      </FormDialog>
    </Card>
  );
}

/** The saved details, one line each. */
function DetailsFacts({ draft: d }: { draft: ContractDraft }) {
  const { t } = useI18n();
  const pair = (name: string, email: string) => [name, email].filter(Boolean).join(" · ") || "–";
  return (
    <Facts>
      <Fact label={t("admin.contracts.fields.legalName")}>{d.legalName || "–"}</Fact>
      <Fact label={t("admin.contracts.fields.address")}>
        <span className="whitespace-pre-line">{d.address || "–"}</span>
      </Fact>
      <Fact label={t("admin.contracts.fields.registrationNumber")}>{d.registrationNumber || "–"}</Fact>
      <Fact label={t("admin.contracts.fields.vatNumber")}>{d.vatNumber || "–"}</Fact>
      <Fact label={t("admin.contracts.fields.representativeName")}>
        {pair(d.representativeName, d.representativeRole)}
      </Fact>
      <Fact label={t("admin.contracts.fields.privacyContactName")}>
        {pair(d.privacyContactName, d.privacyContactEmail)}
      </Fact>
      <Fact label={t("admin.contracts.fields.dpoName")}>{pair(d.dpoName, d.dpoEmail)}</Fact>
      <Fact label={t("admin.contracts.fields.instructionContacts")}>
        {d.instructionContacts.length ? d.instructionContacts.map((c) => pair(c.name, c.email)).join("; ") : "–"}
      </Fact>
      <Fact label={t("admin.contracts.fields.specialCategories")}>
        {t(d.specialCategories ? "common.yes" : "common.no")}
      </Fact>
    </Facts>
  );
}

/** The fields of the details, the same in the page and in the window. */
function ContractDetailsFields({ draft, set }: { draft: ContractDraft; set: SetDraft }) {
  const { t } = useI18n();
  const contacts = draft.instructionContacts;
  const setContact = (i: number, patch: Partial<{ name: string; email: string }>) =>
    set({ instructionContacts: contacts.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("admin.contracts.fields.legalName")}>
          <Input
            required
            maxLength={200}
            value={draft.legalName}
            onChange={(e) => set({ legalName: e.target.value })}
          />
        </Field>
        <Field label={t("admin.contracts.fields.address")} hint={t("admin.contracts.fields.addressHint")}>
          <Textarea
            required
            rows={3}
            maxLength={500}
            value={draft.address}
            onChange={(e) => set({ address: e.target.value })}
          />
        </Field>
        <Field label={t("admin.contracts.fields.registrationNumber")}>
          <Input
            maxLength={60}
            value={draft.registrationNumber}
            onChange={(e) => set({ registrationNumber: e.target.value })}
          />
        </Field>
        <Field label={t("admin.contracts.fields.vatNumber")}>
          <Input maxLength={40} value={draft.vatNumber} onChange={(e) => set({ vatNumber: e.target.value })} />
        </Field>
        <Field label={t("admin.contracts.fields.representativeName")}>
          <Input
            required
            maxLength={120}
            value={draft.representativeName}
            onChange={(e) => set({ representativeName: e.target.value })}
          />
        </Field>
        <Field
          label={t("admin.contracts.fields.representativeRole")}
          hint={t("admin.contracts.fields.representativeRoleHint")}
        >
          <Input
            required
            maxLength={120}
            value={draft.representativeRole}
            onChange={(e) => set({ representativeRole: e.target.value })}
          />
        </Field>
        <Field label={t("admin.contracts.fields.privacyContactName")}>
          <Input
            required
            maxLength={120}
            value={draft.privacyContactName}
            onChange={(e) => set({ privacyContactName: e.target.value })}
          />
        </Field>
        <Field label={t("admin.contracts.fields.privacyContactEmail")}>
          <Input
            required
            type="email"
            maxLength={200}
            value={draft.privacyContactEmail}
            onChange={(e) => set({ privacyContactEmail: e.target.value })}
          />
        </Field>
        <Field label={t("admin.contracts.fields.dpoName")} hint={t("admin.contracts.fields.dpoHint")}>
          <Input maxLength={120} value={draft.dpoName} onChange={(e) => set({ dpoName: e.target.value })} />
        </Field>
        <Field label={t("admin.contracts.fields.dpoEmail")}>
          <Input
            type="email"
            maxLength={200}
            value={draft.dpoEmail}
            onChange={(e) => set({ dpoEmail: e.target.value })}
          />
        </Field>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t("admin.contracts.fields.instructionContacts")}</p>
        <p className="text-xs text-slate-500">{t("admin.contracts.fields.instructionContactsHint")}</p>
        {contacts.map((c, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={t("admin.contracts.fields.contactName")}
              className="max-w-xs"
              required
              maxLength={120}
              value={c.name}
              onChange={(e) => setContact(i, { name: e.target.value })}
            />
            <Input
              aria-label={t("admin.contracts.fields.contactEmail")}
              className="max-w-xs"
              required
              type="email"
              maxLength={200}
              value={c.email}
              onChange={(e) => setContact(i, { email: e.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              onClick={() => set({ instructionContacts: contacts.filter((_, k) => k !== i) })}
            >
              {t("admin.contracts.remove")}
            </Button>
          </div>
        ))}
        {contacts.length < 10 && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => set({ instructionContacts: [...contacts, { name: "", email: "" }] })}
          >
            {t("admin.contracts.addContact")}
          </Button>
        )}
      </div>
      <label className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={draft.specialCategories}
          onChange={(e) => set({ specialCategories: e.target.checked })}
        />
        <span>{t("admin.contracts.fields.specialCategories")}</span>
      </label>
    </>
  );
}

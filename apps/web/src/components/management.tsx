"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ImportEmploymentRequest,
  type EmploymentField,
  type EmploymentPerson,
  type EmploymentImportResult,
  type PersonView,
  type TeamLeadView,
  type UpdateEmploymentRequest,
} from "@academy/contracts";
import { api, saveBlob } from "@/lib/api";
import { parseCsv } from "@/lib/csv";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { ListToolbar, SummaryList, SummaryRow, matches } from "@/components/summary-list";
import { useErrorText } from "@/lib/use-error-text";
import { PanelHeader, useFeedback } from "./admin";

const fields = ["jobTitle", "department", "location", "employeeNumber", "entryDate"] as const;
const headers = ["email", ...fields, "managerEmail"] as const;

/**
 * Administration → People → Employment data: one line per person (job, department, manager), with
 * search; a person's data opens in a window, and so does the CSV import (no forms
 * on the page itself).
 */
export function EmploymentPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [people, setPeople] = useState<EmploymentPerson[]>([]);
  const [search, setSearch] = useState("");
  const [personId, setPersonId] = useState<string | null>(null);
  const importing = useDialog();
  const load = useCallback(async () => setPeople((await api.management.people(token)).people), [token]);
  useEffect(() => {
    void quiet(load);
  }, [load, quiet]);
  const nameOf = (id: string | null) => (id ? (people.find((p) => p.userId === id)?.name ?? null) : null);
  const shown = people.filter((p) => matches(search, p.name, p.email, p.jobTitle, p.department, p.employeeNumber));
  const selected = personId ? people.find((p) => p.userId === personId) : undefined;
  return (
    <Card className="space-y-4">
      <PanelHeader
        title={t("management.employment")}
        subtitle={t("management.intro")}
        action={
          <Button variant="secondary" onClick={() => importing.show()}>
            {t("management.csv")}
          </Button>
        }
      />
      {view}
      {people.length > 0 && (
        <ListToolbar
          search={search}
          onSearch={setSearch}
          searchLabel={t("admin.people.searchLabel")}
          count={people.length}
          shown={shown.length}
        />
      )}
      <SummaryList
        empty={people.length ? t("admin.people.noMatch") : t("admin.people.empty")}
        label={t("management.employment")}
      >
        {shown.map((p) => (
          <SummaryRow
            key={p.userId}
            title={p.name}
            meta={[
              p.email,
              p.jobTitle,
              p.department,
              nameOf(p.managerId) && t("management.managedBy", { name: nameOf(p.managerId)! }),
            ]
              .filter(Boolean)
              .join(" · ")}
            aside={
              <>
                {p.employeeNumber && <span className="text-xs text-slate-500 tabular-nums">{p.employeeNumber}</span>}
                {Object.values(p.managedBy).some(Boolean) && <Badge tone="brand">{t("management.hrManaged")}</Badge>}
                {p.suspended && <Badge tone="amber">{t("admin.people.status.suspended")}</Badge>}
              </>
            }
            onOpen={() => setPersonId(p.userId)}
            openLabel={t("management.editOf", { name: p.name })}
          />
        ))}
      </SummaryList>
      {selected && (
        <EmploymentDialog
          key={selected.userId}
          token={token}
          person={selected}
          people={people}
          onClose={() => setPersonId(null)}
          onSaved={async () => {
            await load();
            void run(async () => t("management.savedFor", { name: selected.name }));
          }}
        />
      )}
      <FormDialog {...importing.props} size="lg" title={t("management.csv")} intro={t("management.csvHint")}>
        <EmploymentImport token={token} onApplied={load} />
      </FormDialog>
    </Card>
  );
}

/** One person's employment data in a window; fields kept by the HR system stay read-only. */
function EmploymentDialog({
  token,
  person,
  people,
  onClose,
  onSaved,
}: {
  token: string;
  person: EmploymentPerson;
  people: EmploymentPerson[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const initial: UpdateEmploymentRequest = {
    jobTitle: person.jobTitle,
    department: person.department,
    location: person.location,
    employeeNumber: person.employeeNumber,
    entryDate: person.entryDate,
    managerId: person.managerId,
  };
  const [form, setForm] = useState<UpdateEmploymentRequest>(initial);
  const [error, setError] = useState<string | null>(null);
  const change = Object.fromEntries(
    Object.entries(form).filter(
      ([key, value]) => !person.managedBy[key as EmploymentField] && value !== person[key as EmploymentField],
    ),
  );
  const origin = (key: EmploymentField) => (
    <span className="text-xs text-slate-500">
      {t("management.source")}: {t(`management.${person.fieldSources[key]?.source ?? "sourceUnknown"}`)}
      {person.managedBy[key] && <> · {t("management.hrManaged")}</>}
    </span>
  );
  const save = async () => {
    setError(null);
    try {
      await api.management.update(token, person.userId, change);
      await onSaved();
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };
  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={t("management.editOf", { name: person.name })}
      intro={person.email}
      onSubmit={save}
      submitDisabled={Object.keys(change).length === 0}
      error={error}
      dirty={Object.keys(change).length > 0}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((key) => (
          <Field key={key} label={t(`management.${key}`)}>
            <Input
              disabled={!!person.managedBy[key]}
              type={key === "entryDate" ? "date" : "text"}
              maxLength={key === "employeeNumber" ? 100 : 200}
              value={form[key] ?? ""}
              onChange={(e) => setForm({ ...form, [key]: e.target.value || null })}
            />
            {origin(key)}
          </Field>
        ))}
        <Field label={t("management.managerId")}>
          <Select
            disabled={!!person.managedBy.managerId}
            value={form.managerId ?? ""}
            onChange={(e) => setForm({ ...form, managerId: e.target.value || null })}
          >
            <option value="">{t("management.none")}</option>
            {people
              .filter((p) => p.userId === form.managerId || (p.userId !== person.userId && !p.suspended))
              .map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.name} — {p.email}
                </option>
              ))}
          </Select>
          {origin("managerId")}
        </Field>
      </div>
    </FormDialog>
  );
}

function EmploymentImport({ token, onApplied }: { token: string; onApplied: () => Promise<void> }) {
  const { t } = useI18n();
  const { run, view } = useFeedback();
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<EmploymentImportResult | null>(null);
  const [rows, setRows] = useState<ImportEmploymentRequest["rows"]>([]);
  const revision = useRef(0);
  const changeCsv = (value: string) => {
    revision.current++;
    setCsv(value);
    setPreview(null);
  };
  const inspect = () =>
    void run(async () => {
      const current = ++revision.current;
      setPreview(null);
      const table = parseCsv(csv);
      const names = table[0]?.map((v) => v.trim()) ?? [];
      if (
        !names.includes("email") ||
        new Set(names).size !== names.length ||
        names.some((v) => !(headers as readonly string[]).includes(v))
      )
        throw new Error(t("management.invalidCsv"));
      const data = table
        .slice(1)
        .map((values) =>
          Object.fromEntries(
            names.map((name, i) => [name, name === "email" ? (values[i]?.trim() ?? "") : values[i]?.trim() || null]),
          ),
        );
      const parsed = ImportEmploymentRequest.parse({ dryRun: true, rows: data });
      const result = await api.management.import(token, parsed);
      if (current === revision.current) {
        setRows(parsed.rows);
        setPreview(result);
      }
    });
  const apply = () =>
    void run(async () => {
      const result = await api.management.import(token, { rows, dryRun: false });
      setPreview(result);
      if (result.applied) {
        await onApplied();
        return t("management.applied");
      }
    });
  const errorKeys = {
    not_found: "management.importErrors.not_found",
    duplicate_person: "management.importErrors.duplicate_person",
    invalid_manager: "management.importErrors.invalid_manager",
    manager_cycle: "management.importErrors.manager_cycle",
    field_owned_by_hr: "management.importErrors.field_owned_by_hr",
  } as const;
  return (
    <div className="space-y-3">
      {view}
      <Button
        variant="secondary"
        onClick={() =>
          saveBlob(new Blob([headers.join(",") + "\n"], { type: "text/csv;charset=utf-8" }), "employment.csv")
        }
      >
        {t("management.sample")}
      </Button>
      <Input
        type="file"
        accept=".csv,text/csv"
        aria-label={t("management.csv")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          const current = ++revision.current;
          setPreview(null);
          if (file)
            void run(async () => {
              const value = await file.text();
              if (current === revision.current) changeCsv(value);
            });
        }}
      />
      <Textarea rows={5} value={csv} aria-label={t("management.csv")} onChange={(e) => changeCsv(e.target.value)} />
      <div className="flex gap-2">
        <Button variant="secondary" disabled={!csv.trim()} onClick={inspect}>
          {t("management.preview")}
        </Button>
        <Button disabled={!preview?.dryRun || preview.rows.some((r) => r.error)} onClick={apply}>
          {t("management.apply")}
        </Button>
      </div>
      {preview && (
        <ul className="space-y-1 text-sm">
          {preview.rows.map((r) => (
            <li key={r.row}>
              {r.row}. {r.email}:{" "}
              {r.error
                ? t(errorKeys[r.error as keyof typeof errorKeys] ?? "management.invalidCsv")
                : t("management.valid")}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function TeamLeadsEditor({ token, teamId, people }: { token: string; teamId: string; people: PersonView[] }) {
  const { t } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [leads, setLeads] = useState<TeamLeadView[]>([]);
  const [personId, setPersonId] = useState("");
  const [kind, setKind] = useState<"lead" | "deputy">("lead");
  useEffect(() => {
    void quiet(async () => setLeads((await api.management.leads(token, teamId)).leads));
  }, [token, teamId, quiet]);
  const update = (value: { userId: string; kind: "lead" | "deputy" }[]) =>
    void run(async () => {
      setLeads((await api.management.setLeads(token, teamId, { leads: value })).leads);
      setPersonId("");
    });
  return (
    <div className="space-y-3">
      <h3 className="font-semibold">{t("management.leads")}</h3>
      {view}
      {!leads.length && <p className="text-sm text-slate-500">{t("management.noLeads")}</p>}
      <ul className="space-y-2">
        {leads.map((lead) => (
          <li className="flex items-center gap-3" key={lead.userId}>
            <span>
              {lead.name} — {t(`management.${lead.kind}`)}
            </span>
            <Button variant="secondary" onClick={() => update(leads.filter((l) => l.userId !== lead.userId))}>
              {t("common.remove")}
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t("management.person")}>
          <Select value={personId} onChange={(e) => setPersonId(e.target.value)}>
            <option value="">{t("management.none")}</option>
            {people
              .filter(
                (p) =>
                  !p.external &&
                  p.status !== "suspended" &&
                  p.status !== "erased" &&
                  !leads.some((l) => l.userId === p.id),
              )
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.email}
                </option>
              ))}
          </Select>
        </Field>
        <Field label={t("management.leads")}>
          <Select value={kind} onChange={(e) => setKind(e.target.value as "lead" | "deputy")}>
            <option value="lead">{t("management.lead")}</option>
            <option value="deputy">{t("management.deputy")}</option>
          </Select>
        </Field>
        <Button disabled={!personId} onClick={() => update([...leads, { userId: personId, kind }])}>
          {t("common.add")}
        </Button>
      </div>
    </div>
  );
}

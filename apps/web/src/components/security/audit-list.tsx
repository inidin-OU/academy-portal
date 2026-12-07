"use client";

import { useMemo, useState } from "react";
import type { AuditEntryView } from "@academy/contracts";
import { Input, Select } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { ListToolbar, SummaryList, SummaryRow } from "@/components/summary-list";
import { useI18n } from "@/lib/i18n";
import { NO_AUDIT_FILTER, auditChoices, filterAudit, type AuditFilter } from "./audit-filter";

/** An entry's action in words, the key itself when there are none. */
function useActionName() {
  const { maybe } = useI18n();
  return (action: string) => maybe(`admin.log.actions.${action.replace(/\./g, "_")}`) ?? action;
}

/**
 * The activity log's entries: a filter row (action, person, date range) over the loaded entries,
 * one line per entry, the entry's details in a window.
 */
export function AuditList({ entries }: { entries: AuditEntryView[] }) {
  const { t, zone } = useI18n();
  const actionName = useActionName();
  const [filter, setFilter] = useState<AuditFilter>(NO_AUDIT_FILTER);
  const [open, setOpen] = useState<AuditEntryView | null>(null);
  const choices = useMemo(() => auditChoices(entries), [entries]);
  const shown = useMemo(() => filterAudit(entries, filter, zone), [entries, filter, zone]);
  const set = (k: keyof AuditFilter) => (e: { target: { value: string } }) =>
    setFilter((f) => ({ ...f, [k]: e.target.value }));
  const filtered = Object.values(filter).some(Boolean);

  if (entries.length === 0) return <p className="text-sm text-slate-500">{t("admin.log.empty")}</p>;
  return (
    <div className="space-y-3">
      <ListToolbar
        count={entries.length}
        shown={shown.length}
        filters={
          <>
            <Select
              value={filter.action}
              onChange={set("action")}
              aria-label={t("admin.log.filter.action")}
              className="!w-auto"
            >
              <option value="">{t("admin.log.filter.allActions")}</option>
              {choices.actions.map((a) => (
                <option key={a} value={a}>
                  {actionName(a)}
                </option>
              ))}
            </Select>
            <Select
              value={filter.person}
              onChange={set("person")}
              aria-label={t("admin.log.filter.person")}
              className="!w-auto"
            >
              <option value="">{t("admin.log.filter.allPeople")}</option>
              {choices.people.map(([id, name]) => (
                <option key={id} value={id}>
                  {id === "system" ? t("admin.log.system") : (name ?? id)}
                </option>
              ))}
            </Select>
            <label className="flex items-center gap-1 text-sm">
              {t("admin.log.filter.from")}
              <Input type="date" value={filter.from} onChange={set("from")} className="!w-auto" />
            </label>
            <label className="flex items-center gap-1 text-sm">
              {t("admin.log.filter.to")}
              <Input type="date" value={filter.to} onChange={set("to")} className="!w-auto" />
            </label>
            {filtered && (
              <button
                type="button"
                onClick={() => setFilter(NO_AUDIT_FILTER)}
                className="text-sm text-brand-600 hover:underline dark:text-brand-300"
              >
                {t("admin.log.filter.clear")}
              </button>
            )}
          </>
        }
      />
      {filtered && <p className="text-xs text-slate-500">{t("admin.log.filter.loadedOnly")}</p>}
      <SummaryList empty={t("admin.log.filter.none")} testId="audit-entries" label={t("admin.log.title")}>
        {shown.map((e) => (
          <AuditRow key={e.seq} entry={e} onOpen={() => setOpen(e)} />
        ))}
      </SummaryList>
      {open && <AuditEntryDialog entry={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function throughText(t: ReturnType<typeof useI18n>["t"], e: AuditEntryView) {
  if (!e.through) return null;
  return e.through.client ? t("admin.log.through", { name: e.through.client }) : t("admin.log.throughDevice");
}

function AuditRow({ entry: e, onOpen }: { entry: AuditEntryView; onOpen: () => void }) {
  const { t, dateTime } = useI18n();
  const actionName = useActionName();
  return (
    <SummaryRow
      testId={`audit-entry-${e.seq}`}
      title={actionName(e.action)}
      meta={[e.actorName ?? t("admin.log.system"), throughText(t, e)].filter(Boolean).join(" · ")}
      aside={<span className="text-xs text-slate-500">{dateTime(e.createdAt)}</span>}
      onOpen={onOpen}
    />
  );
}

/** One entry with everything stored about it: who, through what, on what, when, and its link in the chain. */
function AuditEntryDialog({ entry: e, onClose }: { entry: AuditEntryView; onClose: () => void }) {
  const { t, dateTime } = useI18n();
  const actionName = useActionName();
  const details = Object.keys(e.details ?? {}).length ? JSON.stringify(e.details, null, 2) : null;
  const facts: [string, string | null][] = [
    [t("admin.log.entry.person"), e.actorName ?? t("admin.log.system")],
    [t("admin.log.entry.through"), throughText(t, e)],
    [t("admin.log.entry.target"), e.target],
    [t("admin.log.entry.when"), dateTime(e.createdAt)],
    [t("admin.log.entry.number"), `#${e.seq}`],
  ];
  return (
    <FormDialog open onClose={onClose} title={actionName(e.action)} intro={e.action} testId="audit-entry">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {facts
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-slate-500">{k}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
      </dl>
      {details && (
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">{t("admin.log.entry.details")}</h3>
          <pre className="max-h-64 overflow-auto rounded bg-slate-100 p-2 text-xs dark:bg-slate-800">{details}</pre>
        </div>
      )}
      <p className="text-xs text-slate-500">
        {t("admin.log.entry.hash")} <code className="break-all">{e.hash}</code>
      </p>
    </FormDialog>
  );
}

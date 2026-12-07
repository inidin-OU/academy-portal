"use client";
import { useCallback, useEffect, useState } from "react";
import type { CreativeDate, CreativeDateKind, CreativeProject, CreativeSpace } from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { ContentLink } from "@/components/external-link";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { Fold } from "@/components/fold";
import { FormDialog } from "@/components/form-dialog";
import { fromZonedInput, toZonedInput, zoneName } from "@/lib/time-zone";

/** The inputs show and read the wall clock of the viewer's zone (ADR 0535 addendum Z6). */
const local = (zone: string, iso: string | null) => toZonedInput(iso, zone);
const iso = (zone: string, value: string) => fromZonedInput(value, zone);
const KINDS: CreativeDateKind[] = ["consultation", "walkthrough", "deadline", "other"];

/** Office hours, walkthroughs and deadlines of the room, as in mentoring. Trainers keep them. */
export function CreativeDates({
  token,
  space,
  projects,
}: {
  token: string;
  space: CreativeSpace;
  projects: CreativeProject[];
}) {
  const { t, dateTime } = useI18n(),
    errorText = useErrorText(),
    client = api.creative(token);
  const [dates, setDates] = useState<CreativeDate[]>([]),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0),
    /** The date in the window: one to edit, a new one, or none. */
    [editing, setEditing] = useState<CreativeDate | "new" | null>(null);
  const manage = ["owner", "trainer"].includes(space.myRole) && space.status === "active";
  useEffect(() => {
    let active = true;
    void api
      .creative(token)
      .dates(space.id)
      .then(
        (r) => {
          if (active) setDates(r.dates);
        },
        (e) => {
          if (active) setError(errorText(e));
        },
      );
    return () => {
      active = false;
    };
  }, [token, space.id, refresh, errorText]);
  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await fn();
        setRefresh((n) => n + 1);
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  /** For the window: an error goes back to it, and it stays open. */
  const save = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      setRefresh((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };
  const now = Date.now(),
    upcoming = dates.filter((d) => new Date(d.endsAt ?? d.startsAt).getTime() >= now),
    past = dates.filter((d) => new Date(d.endsAt ?? d.startsAt).getTime() < now).reverse();
  const row = (d: CreativeDate) => (
    <li key={d.id} className="space-y-1 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{t(`creative.dates.kinds.${d.kind}`)}</Badge>
        <span className="font-medium">{d.title}</span>
      </div>
      <p className="text-sm text-slate-500">
        {dateTime(d.startsAt)}
        {d.endsAt ? " – " + dateTime(d.endsAt) : ""}
        {d.projectId ? " · " + (projects.find((p) => p.id === d.projectId)?.title ?? "") : ""}
      </p>
      {d.note && <p className="whitespace-pre-wrap break-words text-sm">{d.note}</p>}
      <div className="flex flex-wrap gap-2">
        {d.link && (
          <ContentLink className="text-sm font-medium text-brand-600" href={d.link}>
            {t("creative.dates.join")} ↗
          </ContentLink>
        )}
        {manage && (
          <>
            <Button variant="ghost" disabled={busy} onClick={() => setEditing(d)}>
              {t("creative.dates.edit")}
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                if (await askConfirm(t("creative.dates.deleteConfirm")))
                  void run(() => client.deleteDate(space.id, d.id));
              }}
            >
              {t("creative.removeItem")}
            </Button>
          </>
        )}
      </div>
    </li>
  );
  return (
    <section className="space-y-4" aria-label={t("creative.dates.title")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{t("creative.dates.title")}</h2>
          <p className="text-sm text-slate-500">{t("creative.dates.hint")}</p>
        </div>
        {manage && (
          <Button disabled={busy} onClick={() => setEditing("new")}>
            {t("creative.dates.add")}
          </Button>
        )}
      </div>
      <ErrorText error={error} />
      {editing && (
        <DateDialog
          value={editing === "new" ? undefined : editing}
          projects={projects}
          onClose={() => setEditing(null)}
          save={(body) =>
            save(() =>
              editing === "new" ? client.createDate(space.id, body) : client.saveDate(space.id, editing.id, body),
            )
          }
        />
      )}
      <Card>
        <h3 className="font-semibold">{t("creative.dates.upcoming")}</h3>
        {!upcoming.length && <p className="mt-2 text-sm text-slate-500">{t("creative.dates.none")}</p>}
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">{upcoming.map(row)}</ul>
      </Card>
      {past.length > 0 && (
        <Fold title={t("creative.dates.past")} count={past.length}>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">{past.map(row)}</ul>
        </Fold>
      )}
    </section>
  );
}
type DateBody = {
  kind: CreativeDateKind;
  title: string;
  startsAt: string;
  endsAt: string | null;
  link: string | null;
  note: string;
  projectId: string | null;
};
/** A date's fields as the window starts with them: the date's, or empty for a new one. */
function dateFields(value: CreativeDate | undefined, zone: string) {
  return {
    kind: value?.kind ?? ("consultation" as CreativeDateKind),
    title: value?.title ?? "",
    start: local(zone, value?.startsAt ?? null),
    end: local(zone, value?.endsAt ?? null),
    link: value?.link ?? "",
    note: value?.note ?? "",
    projectId: value?.projectId ?? "",
  };
}

/** New date or edit date, in a window; an error stays in it. */
function DateDialog({
  value,
  projects,
  onClose,
  save,
}: {
  value?: CreativeDate;
  projects: CreativeProject[];
  onClose: () => void;
  save: (body: DateBody) => Promise<void>;
}) {
  const { t, zone } = useI18n();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const [first] = useState(() => dateFields(value, zone));
  const [kind, setKind] = useState<CreativeDateKind>(first.kind),
    [title, setTitle] = useState(first.title),
    [start, setStart] = useState(first.start),
    [end, setEnd] = useState(first.end);
  const [link, setLink] = useState(first.link),
    [note, setNote] = useState(first.note),
    [projectId, setProjectId] = useState(first.projectId);
  const dirty = title !== first.title || note !== first.note || link !== first.link;
  async function submit() {
    setError(null);
    try {
      await save({
        kind,
        title,
        startsAt: iso(zone, start)!,
        endsAt: iso(zone, end),
        link: link.trim() || null,
        note,
        projectId: projectId || null,
      });
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  }
  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={t(value ? "creative.dates.edit" : "creative.dates.add")}
      error={error}
      dirty={dirty}
      submitLabel={t("creative.save")}
      submitDisabled={!title.trim() || !start}
      onSubmit={submit}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("creative.dates.kind")}>
          <Select value={kind} onChange={(e) => setKind(e.target.value as CreativeDateKind)}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`creative.dates.kinds.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("creative.dates.name")}>
          <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t("creative.dates.start")} hint={t("common.zoneOfInput", { zone: zoneName(zone) })}>
          <Input type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label={t("creative.dates.end")} hint={t("common.zoneOfInput", { zone: zoneName(zone) })}>
          <Input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
        </Field>
        <Field label={t("creative.dates.link")}>
          <Input type="url" maxLength={2000} value={link} onChange={(e) => setLink(e.target.value)} />
        </Field>
        <Field label={t("creative.artifacts.project")}>
          <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">{t("creative.artifacts.noProject")}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Field label={t("creative.dates.note")}>
            <Textarea maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </div>
    </FormDialog>
  );
}

"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { LiveResource, LiveResourceCalendar } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { MoreText } from "@/components/more-text";
import { TabBar, useTab } from "@/components/tabs";
import { useDialog } from "@/components/form-dialog";
import { SummaryList, SummaryRow } from "@/components/summary-list";
import { ResourceDialog } from "@/components/live/resource-dialog";
import { addDaysToDay, fromZonedInput } from "@/lib/time-zone";

/** The page's parts (#calendar, #inventory). */
const PARTS = ["calendar", "inventory"] as const;

function Calendar({
  data,
  from,
  days,
  onFrom,
  onDays,
  onRefresh,
}: {
  data: LiveResourceCalendar | null;
  from: string;
  days: number;
  onFrom: (v: string) => void;
  onDays: (v: number) => void;
  onRefresh: () => void;
}) {
  const { t, dateTime } = useI18n();
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{t("logistics.calendar")}</h2>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t("logistics.from")}>
          <Input type="date" required value={from} onChange={(e) => onFrom(e.target.value)} />
        </Field>
        <Field label={t("logistics.days")}>
          <Select value={days} onChange={(e) => onDays(Number(e.target.value))}>
            {[1, 7, 30, 90].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </Field>
        <Button variant="secondary" onClick={onRefresh}>
          {t("logistics.refresh")}
        </Button>
      </div>
      {data?.bookings.length === 0 && <p>{t("logistics.noBookings")}</p>}
      {data?.truncated && <p role="status">{t("logistics.truncated")}</p>}
      <ul className="space-y-3">
        {data?.bookings.map((b) => (
          <li key={b.sessionId} className="border-t pt-3">
            <Link className="font-medium underline" href={`/live/${b.sessionId}/details`}>
              {b.title}
            </Link>
            <p>
              {dateTime(b.start)} – {dateTime(b.end)}
            </p>
            <p className="text-sm">
              {b.hostName} · {b.resourceIds.map((id) => data.resources.find((r) => r.id === id)?.name).join(", ")}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Inventory({
  resources,
  manage,
  onEdit,
}: {
  resources: LiveResource[];
  manage: boolean;
  onEdit: (r: LiveResource | null) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      {manage && (
        <div className="flex justify-end">
          <Button onClick={() => onEdit(null)}>{t("logistics.newResource")}</Button>
        </div>
      )}
      <SummaryList empty={t("logistics.noResources")} label={t("logistics.inventory")}>
        {resources.map((r) => (
          <SummaryRow
            key={r.id}
            title={r.name}
            meta={[
              t(`logistics.${r.kind}`),
              r.location,
              r.capacity !== null && t("logistics.capacityValue", { count: r.capacity }),
              !r.active && t("logistics.inactive"),
            ]
              .filter(Boolean)
              .join(" · ")}
            actions={
              manage && (
                <Button variant="secondary" onClick={() => onEdit(r)}>
                  {t("logistics.edit")}
                </Button>
              )
            }
          />
        ))}
      </SummaryList>
    </div>
  );
}

export default function ResourcesPage() {
  const { session } = useAuth(),
    { t, today, zone } = useI18n(),
    errorText = useErrorText();
  const [from, setFrom] = useState(() => today());
  const [days, setDays] = useState(7),
    [data, setData] = useState<LiveResourceCalendar | null>(null);
  const [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState(false);
  const [part, setPart] = useTab(PARTS);
  // The resource being edited in the window; null inside: a new one.
  const editing = useDialog<{ resource: LiveResource | null }>();
  const load = useCallback(async () => {
    if (!session || !from || !(can(session.user, "teach") || can(session.user, "manageOrg"))) return;
    try {
      // From 00:00 of the first day to 00:00 after the last, in the viewer's zone (ADR 0535 addendum Z6).
      const start = fromZonedInput(`${from}T00:00`, zone),
        end = fromZonedInput(`${addDaysToDay(from, days)}T00:00`, zone);
      if (!start || !end) return;
      setData(await api.liveResourceCalendar(session.token, start, end));
    } catch (e) {
      setError(errorText(e));
    }
  }, [session, from, days, zone, errorText]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!session) return null;
  // Without the roles, say so instead of an empty page (the API refuses the calendar anyway).
  if (!(can(session.user, "teach") || can(session.user, "manageOrg")))
    return <p className="text-sm text-slate-500">{t("admin.notForYourRoles")}</p>;
  const manage = can(session.user, "manageOrg");
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">{t("logistics.resources")}</h1>
        <MoreText text={t("logistics.resourceHint")} className="mt-1 text-sm text-slate-500" />
      </div>
      <ErrorText error={error} />
      {notice && <p role="status">{t("logistics.saved")}</p>}
      <TabBar
        tabs={[
          { id: "calendar" as const, label: t("logistics.calendar") },
          { id: "inventory" as const, label: `${t("logistics.inventory")} (${data?.resources.length ?? 0})` },
        ]}
        value={part}
        onChange={setPart}
        label={t("logistics.resources")}
      />
      {part === "calendar" ? (
        <Calendar data={data} from={from} days={days} onFrom={setFrom} onDays={setDays} onRefresh={() => void load()} />
      ) : (
        <Inventory
          resources={data?.resources ?? []}
          manage={manage}
          onEdit={(resource) => {
            setNotice(false);
            editing.show({ resource });
          }}
        />
      )}
      {editing.value && (
        <ResourceDialog
          token={session.token}
          resource={editing.value.resource}
          onClose={editing.hide}
          onSaved={() => {
            setNotice(true);
            void load();
          }}
        />
      )}
    </div>
  );
}

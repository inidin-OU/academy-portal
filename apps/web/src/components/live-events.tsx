"use client";
/** Live sessions: scheduling and changing them (format, time, audience, price, course, recording, presenters). */
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  currencies,
  liveVisibilities,
  recordingModes,
  recordingScopes,
  type CourseSummary,
  type RecordingMode,
  type RecordingScope,
  type LiveSession,
  type LiveVisibility,
  type PublicLiveEvent,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { liveVisibilityOptions, useInternalAudience } from "@/lib/organisation-audience";
import { useI18n } from "@/lib/i18n";
import { Badge, Field, Input, Select, Textarea } from "./ui";
import { fromZonedInput, toZonedInput, zoneName } from "@/lib/time-zone";
import { PriceTag } from "./catalog-price";

const DURATIONS = [30, 45, 60, 90, 120, 180, 240, 480];

/** "In one hour, on the hour" on the wall clock of `zone`, the viewer's (ADR 0535 addendum Z6), for a new session. */
export function defaultStart(zone: string): string {
  return `${toZonedInput(new Date(Date.now() + 3600_000), zone).slice(0, 14)}00`;
}

export interface SessionFormValue {
  waitlistEnabled: boolean;
  resourceIds: string[];
  kind: "online" | "in_person";
  location: string;
  attendancePercent: number;
  attendanceMinutes: string;
  title: string;
  description: string;
  start: string;
  durationMinutes: number;
  visibility: LiveVisibility;
  capacity: string;
  courseId: string;
  presenterIds: string[];
  /** Price as typed ("25" or "25,50"); empty: free. */
  price: string;
  currency: string;
  recordingMode: RecordingMode;
  /** Who the recording takes in (ADR 0309). */
  recordingScope: RecordingScope;
  /** Days kept after the session as typed; empty: the organisation's period. */
  recordingKeepDays: string;
}

export const emptySessionForm = (zone: string): SessionFormValue => ({
  waitlistEnabled: true,
  resourceIds: [],
  kind: "online",
  location: "",
  attendancePercent: 80,
  attendanceMinutes: "",
  title: "",
  description: "",
  start: defaultStart(zone),
  durationMinutes: 60,
  visibility: "internal",
  capacity: "",
  courseId: "",
  presenterIds: [],
  price: "",
  currency: "eur",
  // Off unless the host turns it on (ADR 0309).
  recordingMode: "off",
  recordingScope: "consenting",
  recordingKeepDays: "",
});

export const sessionForm = (s: LiveSession, presenterIds: string[], zone: string): SessionFormValue => ({
  waitlistEnabled: s.waitlistEnabled ?? false,
  resourceIds: s.resourceIds ?? [],
  kind: s.kind,
  location: s.location,
  attendancePercent: s.attendancePercent,
  attendanceMinutes: s.attendanceMinutes === null ? "" : String(s.attendanceMinutes),
  title: s.title,
  description: s.description,
  start: toZonedInput(s.scheduledStart, zone),
  durationMinutes: s.durationMinutes,
  visibility: s.visibility,
  capacity: s.capacity === null ? "" : String(s.capacity),
  courseId: s.courseId ?? "",
  presenterIds,
  price: s.priceCents === null ? "" : (s.priceCents / 100).toFixed(2),
  currency: s.currency,
  recordingMode: s.recordingMode,
  recordingScope: s.recordingScope,
  recordingKeepDays: s.recordingKeepDays === null ? "" : String(s.recordingKeepDays),
});

/** The typed price in cents, null for free, NaN when it can't be read. */
export const priceCents = (price: string) => (price.trim() ? Math.round(Number(price.replace(",", ".")) * 100) : null);

export type SessionFieldPart = "details" | "when" | "audience" | "course" | "recording" | "presenters";
const ALL_PARTS: SessionFieldPart[] = ["details", "when", "audience", "course", "recording", "presenters"];

/**
 * Who a session is for. An internal organisation lists nothing publicly (ADR 0485): "public" isn't
 * offered there, unless the session is public already.
 */
function VisibilityField({ value, onChange }: { value: LiveVisibility; onChange: (v: LiveVisibility) => void }) {
  const { t } = useI18n();
  const internal = useInternalAudience();
  return (
    <Field label={t("live.schedule.visibility")} hint={t(`live.visibility.${value}Hint`)}>
      <Select value={value} onChange={(e) => onChange(e.target.value as LiveVisibility)}>
        {liveVisibilityOptions(internal, liveVisibilities, value).map((v) => (
          <option key={v} value={v}>
            {t(`live.visibility.${v}`)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** The price and its currency (admins, not internal sessions); an empty price means free. */
function priceElement(
  t: ReturnType<typeof useI18n>["t"],
  value: SessionFormValue,
  set: (patch: Partial<SessionFormValue>) => void,
) {
  return (
    <div className="grid grid-cols-[1fr_6rem] gap-3">
      <Field label={t("live.schedule.price")} hint={t("live.schedule.priceHint")}>
        <Input
          inputMode="decimal"
          value={value.price}
          onChange={(e) => set({ price: e.target.value })}
          placeholder={t("live.schedule.free")}
        />
      </Field>
      <Field label={t("live.schedule.currency")}>
        <Select value={value.currency} onChange={(e) => set({ currency: e.target.value })}>
          {currencies.map((c) => (
            <option key={c} value={c}>
              {c.toUpperCase()}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}

/** The planning fields, for scheduling a session and for changing it later (all, or some parts). */
export function SessionFields({
  token,
  value,
  onChange,
  selfId,
  canPrice,
  parts = ALL_PARTS,
  scheduleLocked = false,
}: {
  token: string;
  value: SessionFormValue;
  onChange: (v: SessionFormValue) => void;
  selfId: string;
  /** Admins set prices (as for courses); the callers pass false for an internal organisation (ADR 0485, useMayPrice). */
  canPrice: boolean;
  parts?: SessionFieldPart[];
  scheduleLocked?: boolean;
}) {
  const has = (part: SessionFieldPart) => parts.includes(part);
  const { t, zone } = useI18n();
  // An internal organisation has no paid events (ADR 0485): the hint leaves them out.
  const internal = useInternalAudience();
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [resources, setResources] = useState<import("@academy/contracts").LiveResource[]>([]);
  const [trainers, setTrainers] = useState<{ userId: string; name: string }[]>([]);
  useEffect(() => {
    void api.listCourses(token).then(
      (r) => setCourses(r.courses),
      () => {},
    );
    void api.liveResources(token).then(
      (r) => setResources(r.resources),
      () => {},
    );
    void api.liveTrainers(token).then(
      (r) => setTrainers(r.trainers.filter((x) => x.userId !== selfId)),
      () => {},
    );
  }, [token, selfId]);
  const set = (patch: Partial<SessionFormValue>) => onChange({ ...value, ...patch });
  const durations = DURATIONS.includes(value.durationMinutes)
    ? DURATIONS
    : [...DURATIONS, value.durationMinutes].sort((a, b) => a - b);
  return (
    <>
      {has("details") && (
        <>
          <Field label={t("live.attendance.format")}>
            <Select value={value.kind} onChange={(e) => set({ kind: e.target.value as SessionFormValue["kind"] })}>
              <option value="online">{t("live.attendance.online")}</option>
              <option value="in_person">{t("live.attendance.in_person")}</option>
            </Select>
          </Field>
          {value.kind === "in_person" && (
            <Field label={t("live.attendance.location")}>
              <Input
                required
                maxLength={500}
                value={value.location}
                onChange={(e) => set({ location: e.target.value })}
              />
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("live.attendance.percent")}>
              <Input
                type="number"
                min={1}
                max={100}
                value={value.attendancePercent}
                onChange={(e) => set({ attendancePercent: Number(e.target.value) })}
              />
            </Field>
            <Field label={t("live.attendance.minimum")} hint={t("live.attendance.minimumHint")}>
              <Input
                type="number"
                min={1}
                max={1440}
                value={value.attendanceMinutes}
                onChange={(e) => set({ attendanceMinutes: e.target.value })}
              />
            </Field>
          </div>
          <Field label={t("live.schedule.name")}>
            <Input
              required
              minLength={2}
              maxLength={200}
              value={value.title}
              onChange={(e) => set({ title: e.target.value })}
              placeholder={t("live.schedule.namePlaceholder")}
            />
          </Field>
          <Field label={t("live.schedule.description")} hint={t("live.schedule.descriptionHint")}>
            <Textarea
              rows={3}
              maxLength={4000}
              value={value.description}
              onChange={(e) => set({ description: e.target.value })}
              placeholder={t("live.schedule.descriptionPlaceholder")}
            />
          </Field>
        </>
      )}
      {has("when") && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("live.schedule.start")} hint={t("common.zoneOfInput", { zone: zoneName(zone) })}>
            <Input
              type="datetime-local"
              required
              disabled={scheduleLocked}
              value={value.start}
              onChange={(e) => set({ start: e.target.value })}
            />
          </Field>
          <Field label={t("live.schedule.duration")}>
            <Select
              disabled={scheduleLocked}
              value={value.durationMinutes}
              onChange={(e) => set({ durationMinutes: Number(e.target.value) })}
            >
              {durations.map((m) => (
                <option key={m} value={m}>
                  {t("live.schedule.minutes", { count: m })}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      {has("audience") && (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={value.waitlistEnabled}
              onChange={(e) => set({ waitlistEnabled: e.target.checked })}
            />
            {t("logistics.enable")}
          </label>
          <p className="text-xs text-slate-500">
            {t(internal ? "logistics.queueHintInternal" : "logistics.queueHint")}
          </p>
          <VisibilityField value={value.visibility} onChange={(visibility) => set({ visibility })} />
          <Field label={t("live.schedule.capacity")} hint={t("live.schedule.capacityHint")}>
            <Input
              type="number"
              min={1}
              max={100000}
              value={value.capacity}
              onChange={(e) => set({ capacity: e.target.value })}
              placeholder={t("live.schedule.noLimit")}
            />
          </Field>
          {canPrice && value.visibility !== "internal" && priceElement(t, value, set)}
        </>
      )}
      {has("course") && (
        <Field label={t("live.schedule.course")} hint={t("live.schedule.courseHint")}>
          <Select value={value.courseId} onChange={(e) => set({ courseId: e.target.value })}>
            <option value="">{t("live.schedule.noCourse")}</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {has("recording") && (
        <Field
          label={t("live.schedule.recording")}
          hint={t(value.courseId ? "live.schedule.recordingHintCourse" : "live.schedule.recordingHint")}
        >
          <Select value={value.recordingMode} onChange={(e) => set({ recordingMode: e.target.value as RecordingMode })}>
            {recordingModes.map((m) => (
              <option key={m} value={m}>
                {t(`live.schedule.recordingModes.${m}`)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {has("recording") && value.recordingMode !== "off" && <RecordingTerms value={value} set={set} />}
      {has("presenters") && trainers.length > 0 && (
        <fieldset>
          <legend className="mb-1 block text-sm font-medium">{t("live.schedule.presenters")}</legend>
          <p className="mb-2 text-xs text-slate-500">{t("live.schedule.presentersHint")}</p>
          <div className="max-h-36 space-y-1 overflow-y-auto">
            {trainers.map((tr) => (
              <label key={tr.userId} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={value.presenterIds.includes(tr.userId)}
                  onChange={(e) =>
                    set({
                      presenterIds: e.target.checked
                        ? [...value.presenterIds, tr.userId]
                        : value.presenterIds.filter((x) => x !== tr.userId),
                    })
                  }
                />
                {tr.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {has("when") && (
        <fieldset className="space-y-2">
          <legend className="font-medium">{t("logistics.resources")}</legend>
          <p className="text-xs text-slate-500">{t("logistics.resourceHint")}</p>
          {scheduleLocked && <p className="text-xs text-slate-500">{t("errors.resource_started")}</p>}
          <Link href="/live/resources" target="_blank" className="text-sm underline">
            {t("logistics.calendar")}
          </Link>
          {resources
            .filter((r) => r.active || value.resourceIds.includes(r.id))
            .map((r) => (
              <label key={r.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={value.resourceIds.includes(r.id)}
                  disabled={scheduleLocked || (!r.active && !value.resourceIds.includes(r.id))}
                  onChange={(e) =>
                    set({
                      resourceIds: e.target.checked
                        ? [...value.resourceIds, r.id]
                        : value.resourceIds.filter((id) => id !== r.id),
                    })
                  }
                />
                {r.name} · {t(`logistics.${r.kind}`)}
                {r.capacity !== null && ` · ${r.capacity}`}
                {r.location && ` · ${r.location}`}
              </label>
            ))}
        </fieldset>
      )}
    </>
  );
}

/** The form's values as the API takes them. */
export const sessionBody = (v: SessionFormValue, canPrice: boolean, zone: string) => ({
  waitlistEnabled: v.waitlistEnabled,
  resourceIds: v.resourceIds,
  ...(canPrice ? { priceCents: v.visibility === "internal" ? null : priceCents(v.price), currency: v.currency } : {}),
  kind: v.kind,
  location: v.location,
  attendancePercent: v.attendancePercent,
  attendanceMinutes: v.attendanceMinutes ? Number(v.attendanceMinutes) : null,
  title: v.title.trim(),
  description: v.description,
  scheduledStart: fromZonedInput(v.start, zone) ?? "",
  durationMinutes: v.durationMinutes,
  visibility: v.visibility,
  capacity: v.capacity ? Number(v.capacity) : null,
  presenterIds: v.presenterIds,
  recordingMode: v.kind === "in_person" ? ("off" as const) : v.recordingMode,
  recordingScope: v.recordingScope,
  ...(v.recordingMode !== "off" && v.recordingKeepDays ? { recordingKeepDays: Number(v.recordingKeepDays) } : {}),
});

/** Who a planned recording takes in, and how long it is kept: participants see both before they agree (ADR 0309). */
export function RecordingTerms({
  value,
  set,
}: {
  value: Pick<SessionFormValue, "recordingScope" | "recordingKeepDays">;
  set: (patch: Partial<SessionFormValue>) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <fieldset className="space-y-2">
        <legend className="mb-1 block text-sm font-medium">{t("live.schedule.recordingScope")}</legend>
        {recordingScopes.map((scope) => (
          <label key={scope} className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="recording-scope"
              checked={value.recordingScope === scope}
              onChange={() => set({ recordingScope: scope })}
              className="mt-1"
            />
            <span>
              <span className="block font-medium">{t(`live.schedule.recordingScopes.${scope}`)}</span>
              <span className="text-xs text-slate-500">{t(`live.schedule.recordingScopeHints.${scope}`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Field label={t("live.schedule.recordingKeepDays")} hint={t("live.schedule.recordingKeepDaysHint")}>
        <Input
          type="number"
          min={1}
          max={3650}
          value={value.recordingKeepDays}
          onChange={(e) => set({ recordingKeepDays: e.target.value })}
        />
      </Field>
    </>
  );
}

export function VisibilityBadge({ visibility }: { visibility: LiveVisibility }) {
  const { t } = useI18n();
  if (visibility === "internal") return null;
  return <Badge tone={visibility === "public" ? "green" : "slate"}>{t(`live.visibility.${visibility}`)}</Badge>;
}

/** An upcoming session on the public catalog page. */
export function PublicEventCard({ event, href }: { event: PublicLiveEvent; href: string }) {
  const { t, dateTime } = useI18n();
  return (
    <Link
      href={href}
      className="flex h-full w-full flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-brand-500 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
    >
      <p className="text-sm font-semibold text-teal-600">{dateTime(event.scheduledStart)}</p>
      <h3 className="mt-2 font-semibold break-words text-brand-600">{event.title}</h3>
      <p>{event.location || t("live.attendance.online")}</p>
      {event.description && <p className="mt-2 line-clamp-3 text-sm text-slate-500">{event.description}</p>}
      <p className="mt-auto pt-4 text-xs text-slate-500">
        {t("catalog.events.meta", { minutes: event.durationMinutes, host: event.hostName })}
        {event.seatsLeft !== null &&
          ` · ${event.seatsLeft > 0 ? t("catalog.events.seatsLeft", { count: event.seatsLeft }) : t("catalog.events.full")}`}
      </p>
      <div className="mt-3">
        <PriceTag course={event} />
      </div>
    </Link>
  );
}

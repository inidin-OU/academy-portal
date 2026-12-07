import {
  can,
  reportLabels,
  reportSuccess,
  type Locale,
  type ReportDefinitionView,
  type ReportGroup,
  type ReportOptions,
  type ReportResult,
  type ReportSpec,
  type ReportValue,
  textLocale,
  type TextLocale,
} from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import type { Mail } from "../../mail/mailer.js";
import { managedUserIds, managementEnabled } from "./management.js";
import { reconcile } from "./records.js";
import { assignments, visibility, type ReportActor } from "./reports.js";
import { memberDueSql } from "../../time/deadlines.js";

/** A row with every column of its source, plus the ids its groups are keyed by. */
type Row = Record<string, ReportValue> & { state: string; mainDate: string | null };
const iso = (d: Date | string | null) => (d === null ? null : typeof d === "string" ? d : d.toISOString());
const day = (d: Date | string | null) =>
  d === null ? null : typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);
const LIMIT = 50_000;
function bounded<T>(rows: T[]): T[] {
  // Never silently truncate counts or an emailed audit report.
  if (rows.length > LIMIT) throw new HttpError(422, "report_too_large", "report scope exceeds 50000 rows");
  return rows;
}

function peopleFilter(tx: Tx, spec: ReportSpec) {
  const f = spec.filters;
  return tx`${f.department ? tx`and u.department = ${f.department}` : tx``}
    ${f.location ? tx`and u.location = ${f.location}` : tx``}
    ${f.managerId ? tx`and u.manager_id = ${f.managerId}` : tx``}
    and not u.external and u.suspended_at is null and u.erased_at is null`;
}
const personSelect = (tx: Tx) =>
  tx`u.id as user_id, u.name, u.email, u.department, u.location, manager.id as manager_id, manager.name as manager`;
const managerJoin = (tx: Tx) =>
  tx`left join users manager on manager.id = u.manager_id and not manager.external and manager.erased_at is null`;

async function roundRows(tx: Tx, actor: ReportActor, spec: ReportSpec, now: Date): Promise<Row[]> {
  await reconcile(tx, actor.tenantId);
  const f = spec.filters;
  const rows = await assignments(
    tx,
    actor,
    { kind: "compliance", groupBy: "team", days: 30, teamId: f.teamId, courseId: f.courseId, department: f.department },
    now,
  );
  return rows
    .filter((r) => (!f.location || r.location === f.location) && (!f.managerId || r.managerId === f.managerId))
    .map((r) => ({
      name: r.name,
      email: r.email,
      department: r.department,
      location: r.location,
      manager: r.manager,
      managerId: r.managerId,
      team: r.team,
      teamId: r.teamId,
      course: r.course,
      courseId: r.courseId,
      state: r.state,
      dueAt: r.dueAt,
      completedAt: r.completedAt,
      validUntil: r.validUntil,
      mainDate: r.dueAt ?? r.completedAt ?? r.validUntil,
    }));
}

async function progressRows(tx: Tx, actor: ReportActor, spec: ReportSpec, now: Date): Promise<Row[]> {
  const f = spec.filters;
  const { fragment: visible } = await visibility(tx, actor);
  const rows = bounded(
    await tx<
      {
        userId: string;
        name: string;
        email: string;
        department: string | null;
        location: string | null;
        managerId: string | null;
        manager: string | null;
        courseId: string;
        course: string;
        enrolledAt: Date;
        dueAt: Date | null;
        items: number;
        done: number;
        started: number;
        completedAt: Date | null;
      }[]
    >`
    select ${personSelect(tx)}, c.id as course_id, c.title as course, e.created_at as enrolled_at, e.due_at,
      coalesce(p.items, 0)::int as items, coalesce(p.done, 0)::int as done, coalesce(p.started, 0)::int as started,
      course_completed_at(c.id, u.id) as completed_at
    from (select course_id, user_id, created_at, ${memberDueSql(tx, "course_enrollments", tx`user_id`)} as due_at from course_enrollments where status = 'active'
      union all
      -- Open courses need no enrolment: whoever started one counts from their first step. A lesson of another
      -- course learned through a link counts for the course that links it, not for that course (ADR 0559).
      select s.course_id, s.user_id, min(s.at), null::timestamptz from (
          select m.course_id, lp.user_id, lp.updated_at as at from lo_progress lp
            join learning_objects lo on lo.id = lp.learning_object_id join course_modules m on m.id = lo.module_id
            where not exists (select 1 from linked_lesson_progress l
              where l.user_id = lp.user_id and l.learning_object_id = lp.learning_object_id)
          union all
          select l.course_id, l.user_id, l.first_at from linked_lesson_progress l) s
        where not exists (select 1 from course_enrollments x where x.course_id = s.course_id and x.user_id = s.user_id)
        group by s.course_id, s.user_id) e
    join courses c on c.id = e.course_id join users u on u.id = e.user_id ${managerJoin(tx)}
    -- What counts for the person (ADR 0559): the main path and the ways that count at choices, no deep dives.
    left join lateral (select count(*) as items, count(lp.status) filter (where lp.status = 'completed') as done, count(lp.status) as started
      from course_counted_items(c.id, u.id) lo(id)
      left join lo_progress lp on lp.learning_object_id = lo.id and lp.user_id = u.id) p on true
    where c.kind = 'course' ${peopleFilter(tx, spec)} ${visible}
      ${f.courseId ? tx`and c.id = ${f.courseId}` : tx``}
      ${f.teamId ? tx`and exists (select 1 from team_members tm where tm.team_id = ${f.teamId} and tm.user_id = u.id)` : tx``}
    order by c.title, u.name, u.id limit ${LIMIT + 1}`,
  );
  return rows.map((r) => ({
    name: r.name,
    email: r.email,
    department: r.department,
    location: r.location,
    manager: r.manager,
    managerId: r.managerId,
    course: r.course,
    courseId: r.courseId,
    enrolledAt: iso(r.enrolledAt),
    dueAt: iso(r.dueAt),
    progress: r.items ? Math.round((r.done / r.items) * 100) : 0,
    completedAt: iso(r.completedAt),
    state: r.completedAt
      ? "completed"
      : r.dueAt && r.dueAt.getTime() < now.getTime()
        ? "overdue"
        : r.started
          ? "in_progress"
          : "not_started",
    mainDate: iso(r.enrolledAt),
  }));
}

async function attendanceRows(tx: Tx, actor: ReportActor, spec: ReportSpec): Promise<Row[]> {
  const f = spec.filters;
  // Trainers see the sessions they hold as well as those of the courses they made.
  const { fragment: visible } = await visibility(
    tx,
    actor,
    tx`(c.created_by = ${actor.id} or s.host_id = ${actor.id})`,
  );
  const rows = bounded(
    await tx<
      {
        userId: string;
        name: string;
        email: string;
        department: string | null;
        location: string | null;
        managerId: string | null;
        manager: string | null;
        sessionId: string;
        session: string;
        courseId: string | null;
        course: string | null;
        startsAt: Date;
        status: string;
        minutes: number;
      }[]
    >`
    select ${personSelect(tx)}, s.id as session_id, s.title as session, c.id as course_id, c.title as course,
      s.scheduled_start as starts_at, a.status, a.minutes
    from live_attendance_marks a join live_sessions s on s.id = a.session_id left join courses c on c.id = s.course_id
    join users u on u.id = a.user_id ${managerJoin(tx)}
    where true ${peopleFilter(tx, spec)} ${visible} ${f.courseId ? tx`and c.id = ${f.courseId}` : tx``}
    order by s.scheduled_start desc, u.name, u.id limit ${LIMIT + 1}`,
  );
  return rows.map((r) => ({
    name: r.name,
    email: r.email,
    department: r.department,
    location: r.location,
    manager: r.manager,
    managerId: r.managerId,
    session: r.session,
    sessionId: r.sessionId,
    course: r.course,
    courseId: r.courseId,
    startsAt: iso(r.startsAt),
    state: r.status,
    minutes: r.minutes,
    mainDate: iso(r.startsAt),
  }));
}

async function evidenceRows(tx: Tx, actor: ReportActor, spec: ReportSpec): Promise<Row[]> {
  // Course authorship grants nothing here: evidence is the organisation's and the managers' (ADR 0031).
  const { fragment: visible } = await visibility(tx, actor, tx`false`);
  const rows = bounded(
    await tx<
      {
        userId: string;
        name: string;
        email: string;
        department: string | null;
        location: string | null;
        managerId: string | null;
        manager: string | null;
        title: string;
        provider: string;
        completedOn: Date | string;
        validUntil: Date | string | null;
        passed: boolean;
        status: string;
      }[]
    >`
    select ${personSelect(tx)}, x.title, x.provider, x.completed_on, x.valid_until, x.passed, x.status
    from external_trainings x join users u on u.id = x.user_id ${managerJoin(tx)}
    where true ${peopleFilter(tx, spec)} ${visible}
    order by x.completed_on desc, u.name, x.id limit ${LIMIT + 1}`,
  );
  return rows.map((r) => ({
    name: r.name,
    email: r.email,
    department: r.department,
    location: r.location,
    manager: r.manager,
    managerId: r.managerId,
    title: r.title,
    provider: r.provider,
    completedOn: day(r.completedOn),
    validUntil: day(r.validUntil),
    passed: r.passed,
    state: r.status,
    mainDate: day(r.completedOn),
  }));
}

/** Current snapshot of a report as this person may see it; a period filters the source's main date. */
export async function runReport(tx: Tx, actor: ReportActor, spec: ReportSpec, now = new Date()): Promise<ReportResult> {
  const all =
    spec.source === "rounds"
      ? await roundRows(tx, actor, spec, now)
      : spec.source === "progress"
        ? await progressRows(tx, actor, spec, now)
        : spec.source === "attendance"
          ? await attendanceRows(tx, actor, spec)
          : await evidenceRows(tx, actor, spec);
  const f = spec.filters;
  const horizon = f.expiringWithinDays ? now.getTime() + f.expiringWithinDays * 86400_000 : 0;
  const rows = all.filter((r) => {
    if (f.states?.length && !f.states.includes(r.state)) return false;
    const date = r.mainDate?.slice(0, 10) ?? null;
    if ((f.from || f.until) && (!date || (f.from && date < f.from) || (f.until && date > f.until))) return false;
    if (f.expiringWithinDays) {
      const until = typeof r.validUntil === "string" ? Date.parse(r.validUntil) : NaN;
      if (!(until >= now.getTime() - (spec.source === "evidence" ? 86400_000 : 0) && until <= horizon)) return false;
    }
    return true;
  });
  const counts: Record<string, number> = {};
  const groups = new Map<string, ReportGroup>();
  const success = reportSuccess[spec.source];
  for (const row of rows) {
    counts[row.state] = (counts[row.state] ?? 0) + 1;
    if (!spec.groupBy) continue;
    const label = row[spec.groupBy] ?? null;
    const key = JSON.stringify(row[`${spec.groupBy}Id`] ?? label);
    const group = groups.get(key) ?? {
      key,
      label: label === null ? null : String(label),
      total: 0,
      counts: {},
      rate: 0,
    };
    group.total++;
    group.counts[row.state] = (group.counts[row.state] ?? 0) + 1;
    group.rate = (group.counts[success] ?? 0) / group.total;
    groups.set(key, group);
  }
  return {
    generatedAt: now.toISOString(),
    spec,
    rows: rows.map((r) => Object.fromEntries(spec.columns.map((c) => [c, r[c] ?? null]))),
    groups: [...groups.values()].sort((a, b) => (a.label ?? "").localeCompare(b.label ?? "")),
    total: rows.length,
    counts,
  };
}

/** Choices for filters and recipients, limited to what this person may report on. */
export async function reportOptions(tx: Tx, actor: ReportActor): Promise<ReportOptions> {
  const admin = can(actor, "manageHr");
  const managed = admin ? [] : await managedUserIds(tx, actor.id);
  const teach = can(actor, "teach");
  const people = admin
    ? tx`true`
    : tx`(${managed.length ? tx`u.id in ${tx(managed)}` : tx`false`}
    or ${teach ? tx`exists (select 1 from course_enrollments e join courses c on c.id = e.course_id where e.user_id = u.id and c.created_by = ${actor.id})` : tx`false`})`;
  const visible = await tx<
    { department: string | null; location: string | null; managerId: string | null; manager: string | null }[]
  >`
    select distinct u.department, u.location, manager.id as manager_id, manager.name as manager
    from users u ${managerJoin(tx)} where not u.external and u.erased_at is null and u.suspended_at is null and ${people}`;
  const teams = await tx<{ id: string; name: string }[]>`select t.id, t.name from teams t
    where ${admin ? tx`true` : tx`exists (select 1 from team_members tm join users u on u.id = tm.user_id where tm.team_id = t.id and ${people})`}
    order by t.name, t.id`;
  const courses = await tx<
    { id: string; name: string }[]
  >`select c.id, c.title as name from courses c where c.kind = 'course'
    and ${
      admin
        ? tx`true`
        : tx`(${teach ? tx`c.created_by = ${actor.id}` : tx`false`}
      or exists (select 1 from course_enrollments e join users u on u.id = e.user_id where e.course_id = c.id and ${people}))`
    }
    order by c.title, c.id`;
  const staff = await tx<{ id: string; name: string; roles: string[] }[]>`select u.id, u.name, u.roles from users u
    where not u.external and u.erased_at is null and u.suspended_at is null
      and (u.roles && array['global_admin', 'hr', 'trainer']::text[] or exists (select 1 from team_leads l where l.user_id = u.id)
        or exists (select 1 from users r where r.manager_id = u.id))
    order by u.name, u.id limit 500`;
  const distinct = (values: (string | null)[]) =>
    [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
  const managers = new Map(
    visible.flatMap((v) => (v.managerId ? [[v.managerId, { id: v.managerId, name: v.manager ?? "" }] as const] : [])),
  );
  return {
    teams,
    courses,
    departments: distinct(visible.map((v) => v.department)),
    locations: distinct(visible.map((v) => v.location)),
    managers: [...managers.values()].sort((a, b) => a.name.localeCompare(b.name)),
    recipients: staff.map(({ id, name }) => ({ id, name })),
  };
}

/** Whether a person may receive and run reports at all; their own scope applies to what they receive. */
export async function mayReport(tx: Tx, user: { id: string; roles: string[] }): Promise<boolean> {
  return (
    can(user as ReportActor, "manageHr") || can(user as ReportActor, "teach") || (await managementEnabled(tx, user.id))
  );
}

export interface DefinitionRow {
  id: string;
  tenantId: string;
  ownerId: string;
  ownerName: string;
  name: string;
  spec: ReportSpec;
  shared: boolean;
  cadence: ReportDefinitionView["cadence"];
  recipientIds: string[];
  version: number;
  nextRunAt: Date | null;
  lastSentAt: Date | null;
  lastError: ReportDefinitionView["lastError"];
}
export async function definitionViews(tx: Tx, userId: string, rows: DefinitionRow[]): Promise<ReportDefinitionView[]> {
  const ids = [...new Set(rows.flatMap((r) => r.recipientIds))];
  const names = new Map(
    (ids.length
      ? await tx<
          { id: string; name: string }[]
        >`select id, name from users where id in ${tx(ids)} and erased_at is null`
      : []
    ).map((u) => [u.id, u.name]),
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    spec: r.spec,
    shared: r.shared,
    owner: { id: r.ownerId, name: r.ownerName },
    mine: r.ownerId === userId,
    cadence: r.cadence,
    recipients: r.recipientIds.flatMap((id) => (names.has(id) ? [{ id, name: names.get(id)! }] : [])),
    nextRunAt: iso(r.nextRunAt),
    lastSentAt: iso(r.lastSentAt),
    lastError: r.lastError,
  }));
}

/** RFC-style quoting plus protection against spreadsheet formulas; groups come first when the report has them. */
export function reportResultCsv(report: ReportResult, locale: Locale = "en"): string {
  const text = reportLabels[textLocale(locale)];
  const cell = (value: ReportValue) => {
    let s = value === null ? "" : typeof value === "boolean" ? (value ? text.yes : text.no) : String(value);
    if (typeof value === "string" && (/^\s*[=+\-@]/u.test(s) || /^[\t\r\n]/u.test(s))) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const states = Object.keys(report.counts);
  const label = (column: string) => text.columns[column as keyof typeof text.columns] ?? column;
  const value = (column: string, v: ReportValue) =>
    column === "state" && typeof v === "string"
      ? (text.states[v as keyof typeof text.states] ?? v)
      : typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/u.test(v)
        ? v.slice(0, 10)
        : v;
  const lines: ReportValue[][] = [];
  if (report.spec.groupBy) {
    lines.push([
      label(report.spec.groupBy),
      text.total,
      ...states.map((s) => text.states[s as keyof typeof text.states] ?? s),
      text.rate,
    ]);
    for (const g of report.groups)
      lines.push([
        value(report.spec.groupBy, g.label) ?? text.none,
        g.total,
        ...states.map((s) => g.counts[s] ?? 0),
        Math.round(g.rate * 10000) / 100,
      ]);
    lines.push([]);
  }
  lines.push(report.spec.columns.map(label));
  for (const row of report.rows) lines.push(report.spec.columns.map((c) => value(c, row[c] ?? null)));
  return "﻿" + lines.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

const mailText = {
  en: { intro: "Your current report is attached as a CSV file. It shows what you may see.", open: "Open reports" },
  de: {
    intro: "Ihr aktueller Bericht ist als CSV-Datei angehängt. Er zeigt, was Sie sehen dürfen.",
    open: "Berichte öffnen",
  },
  fr: {
    intro: "Votre rapport actuel est joint au format CSV. Il montre ce que vous êtes autorisé à voir.",
    open: "Ouvrir les rapports",
  },
  es: {
    intro: "Su informe actual se adjunta como archivo CSV. Muestra lo que usted puede ver.",
    open: "Abrir informes",
  },
  it: {
    intro: "Il rapporto aggiornato è allegato in formato CSV. Mostra ciò che Lei può vedere.",
    open: "Apri i rapporti",
  },
  et: {
    intro: "Teie praegune aruanne on lisatud CSV-failina. See sisaldab andmeid, mida teil on lubatud näha.",
    open: "Ava aruanded",
  },
} satisfies Record<TextLocale, object>;
const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function definitionMail(
  report: ReportResult,
  to: string,
  locale: Locale | null,
  name: string,
  webUrl: string,
): Mail {
  const text = mailText[textLocale(locale ?? "en")];
  const link = `${webUrl}/reports`;
  return {
    to,
    subject: `${name}: ${reportLabels[textLocale(locale ?? "en")].sources[report.spec.source]}`,
    text: `${text.intro}\n${report.generatedAt}\n\n${text.open}: ${link}`,
    html: `<p>${escape(text.intro)}</p><p>${escape(report.generatedAt)}</p><p><a href="${escape(link)}">${escape(text.open)}</a></p>`,
    attachments: [
      {
        filename: `report-${report.spec.source}.csv`,
        content: reportResultCsv(report, locale ?? "en"),
        contentType: "text/csv; charset=utf-8",
      },
    ],
  };
}

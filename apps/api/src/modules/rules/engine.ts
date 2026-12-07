/** The rule engine: who a rule acts on, what its actions do to each subject, and the hourly sweep. */
import {
  can,
  RuleAction,
  RuleCondition,
  RuleTrigger,
  textLocale,
  type Locale,
  type RulePreview,
  type Role,
  type TextLocale,
} from "@academy/contracts";
import { presetEngagement } from "../age/routes.js";
import { z } from "zod";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import type { Mail, Mailer } from "../../mail/mailer.js";
import { restricts } from "../../policy/person-rights.js";
import { audit } from "../../compliance/audit.js";
import { grantRole, reconcile, withdrawRole } from "../teams/records.js";
import { memberDaysAheadSql, memberZoneSql } from "../../time/deadlines.js";
import { platformTimeZone } from "../../time/platform-zone.js";
import { mailDayIn } from "../../time/recipient.js";

/** A person as conditions see them. */
interface Person {
  id: string;
  name: string;
  department: string | null;
  location: string | null;
  jobTitle: string | null;
}
/** Something a rule acts on once: a person, a change of theirs, or one of their rounds. */
interface Subject {
  key: string;
  person: Person;
  teamId?: string;
  course?: string;
  date?: Date;
  /** The person's zone: the mail names `date` as their day (ADR 0535 W2, addendum Z6). */
  zone?: string;
  field?: string;
  value?: string | null;
}
/** A rule as stored, with its trigger, conditions and actions parsed. */
export interface StoredRule {
  id: string;
  tenantId: string;
  name: string;
  enabled: boolean;
  trigger: RuleTrigger;
  conditions: RuleCondition[];
  actions: RuleAction[];
  activeSince: Date;
}

const fieldOf = (p: Person, field: RuleCondition["field"]) =>
  (field === "jobTitle" ? p.jobTitle : p[field])?.trim() ?? "";
/** Whether a person meets all of a rule's conditions. */
export function matches(p: Person, conditions: RuleCondition[]): boolean {
  return conditions.every((c) => {
    const v = fieldOf(p, c.field).toLocaleLowerCase();
    const values = c.values.map((x) => x.toLocaleLowerCase());
    switch (c.op) {
      case "is":
        return v === values[0];
      case "is_not":
        return v !== values[0];
      case "one_of":
        return values.includes(v);
      case "contains":
        return values.some((x) => v.includes(x));
      case "empty":
        return !v;
      case "not_empty":
        return !!v;
    }
  });
}

const people = (tx: Tx) => tx`select u.id, u.name, u.department, u.location, u.job_title from users u
  where not u.external and u.erased_at is null and u.suspended_at is null`;
const CAP = 500;

/** What the rule's trigger offers now, before conditions and before what it already did. */
async function candidates(tx: Tx, rule: Pick<StoredRule, "trigger" | "activeSince">, now: Date): Promise<Subject[]> {
  const t = rule.trigger;
  if (t.type === "person_new") {
    const rows = await tx<
      Person[]
    >`${people(tx)} and coalesce(u.joined_at, u.created_at) >= ${rule.activeSince} order by u.created_at, u.id limit 5000`;
    return rows.map((p) => ({ key: `person:${p.id}`, person: p }));
  }
  if (t.type === "field_changed") {
    // Only each person's latest change counts: conditions read the fields as they are now.
    const rows = await tx<
      (Person & { changeId: string; newValue: string | null })[]
    >`select c.change_id, c.new_value, p.* from (
        select distinct on (user_id) id::text as change_id, user_id, new_value from employment_changes
        where field = ${t.field} and changed_at >= ${rule.activeSince} order by user_id, id desc) c
      join (${people(tx)}) p on p.id = c.user_id order by c.change_id limit 5000`;
    return rows.map(({ changeId, newValue, ...p }) => ({
      key: `change:${changeId}`,
      person: p,
      field: t.field,
      value: newValue,
    }));
  }
  const overdue = t.type === "round_overdue";
  const rows = await tx<(Person & { recordId: string; teamId: string; course: string; at: Date; zone: string })[]>`
    select r.id as record_id, q.team_id, c.title as course, ${overdue ? tx`r.due_at` : tx`r.valid_until`} as at,
      ${memberZoneSql(tx, tx`r.user_id`)} as zone, p.*
    from training_records r join training_requirements q on q.id = r.requirement_id and q.archived_at is null
    join courses c on c.id = q.course_id join (${people(tx)}) p on p.id = r.user_id
    where ${
      // Days are the person's, in their zone (ADR 0535, addendum "follow-ups"), as in the reports: overdue for N days
      // is N calendar days after the deadline at the same time of day there; expiring within N days runs to the
      // end of their Nth day from today.
      overdue
        ? tx`r.status = 'open' and q.kind = 'mandatory'
            and ((r.due_at at time zone ${memberZoneSql(tx, tx`r.user_id`)}) + make_interval(days => ${t.days}))
              at time zone ${memberZoneSql(tx, tx`r.user_id`)} <= ${now}`
        : tx`r.status = 'completed' and r.valid_until is not null and r.valid_until >= ${now}
            and r.valid_until <= ${memberDaysAheadSql(tx, tx`${t.days}`, tx`r.user_id`, now)}`
    }
    order by at, r.id limit 5000`;
  // An expiring proof is a new subject for each validity; an overdue round once.
  // zone: utc – the key names the validity's instant (24:00 in the person's zone since Z4b), not a calendar day
  return rows.map(({ recordId, teamId, course, at, zone, ...p }) => ({
    key: overdue ? `round:${recordId}` : `valid:${recordId}:${at.toISOString().slice(0, 10)}`,
    person: p,
    teamId,
    course,
    date: at,
    zone,
  }));
}

async function pending(
  tx: Tx,
  rule: StoredRule | (Pick<StoredRule, "trigger" | "conditions" | "activeSince"> & { id?: undefined }),
  now: Date,
) {
  const all = (await candidates(tx, rule, now)).filter((s) => matches(s.person, rule.conditions));
  if (!rule.id || !all.length) return all;
  const done = new Set(
    (
      await tx<
        { subjectKey: string }[]
      >`select subject_key from automation_rule_runs where rule_id = ${rule.id} and subject_key in ${tx(all.map((s) => s.key))}`
    ).map((r) => r.subjectKey),
  );
  return all.filter((s) => !done.has(s.key));
}

/** "Affects 37 people": who a rule would act on if it ran now (a new rule counts present people as new). */
export async function previewRule(
  tx: Tx,
  rule: { trigger: RuleTrigger; conditions: RuleCondition[] },
  now = new Date(),
): Promise<RulePreview> {
  const subjects =
    rule.trigger.type === "person_new" || rule.trigger.type === "field_changed"
      ? (await tx<Person[]>`${people(tx)} order by u.name, u.id limit 20000`)
          .filter((p) => matches(p, rule.conditions))
          .map((p) => ({ key: p.id, person: p }))
      : await pending(tx, { ...rule, activeSince: new Date(0) }, now);
  const byPerson = new Map(subjects.map((s) => [s.person.id, s.person]));
  return {
    people: byPerson.size,
    subjects: subjects.length,
    sample: [...byPerson.values()].slice(0, 20).map((p) => ({ id: p.id, name: p.name })),
  };
}

const copy = {
  en: {
    person_new: "{name} is new in the organisation.",
    field_changed: "{name}: {field} is now {value}.",
    round_overdue: "{name}: {course} has been due since {date}.",
    evidence_expiring: "{name}: {course} is valid until {date}.",
    fields: { department: "department", location: "location", jobTitle: "job title", managerId: "line manager" },
    footer: "You receive this because of the rule “{rule}”.",
    open: "Open the academy",
    empty: "—",
  },
  de: {
    person_new: "{name} ist neu in der Organisation.",
    field_changed: "{name}: {field} ist jetzt {value}.",
    round_overdue: "{name}: {course} ist seit {date} fällig.",
    evidence_expiring: "{name}: {course} ist gültig bis {date}.",
    fields: {
      department: "Abteilung",
      location: "Standort",
      jobTitle: "Stellenbezeichnung",
      managerId: "Linienvorgesetzte",
    },
    footer: "Sie erhalten diese Nachricht wegen der Regel „{rule}“.",
    open: "Akademie öffnen",
    empty: "—",
  },
  fr: {
    person_new: "{name} est nouveau dans l’organisation.",
    field_changed: "{name} : {field} est désormais {value}.",
    round_overdue: "{name} : {course} est dû depuis le {date}.",
    evidence_expiring: "{name} : {course} est valable jusqu’au {date}.",
    fields: {
      department: "service",
      location: "site",
      jobTitle: "intitulé de poste",
      managerId: "responsable hiérarchique",
    },
    footer: "Vous recevez ce message en raison de la règle « {rule} ».",
    open: "Ouvrir l’académie",
    empty: "—",
  },
  es: {
    person_new: "{name} es nuevo en la organización.",
    field_changed: "{name}: {field} ahora es {value}.",
    round_overdue: "{name}: {course} está pendiente desde el {date}.",
    evidence_expiring: "{name}: {course} es válido hasta el {date}.",
    fields: { department: "departamento", location: "sede", jobTitle: "puesto", managerId: "superior jerárquico" },
    footer: "Recibe este mensaje por la regla «{rule}».",
    open: "Abrir la academia",
    empty: "—",
  },
  it: {
    person_new: "{name} è nuovo nell’organizzazione.",
    field_changed: "{name}: {field} ora è {value}.",
    round_overdue: "{name}: {course} è in scadenza dal {date}.",
    evidence_expiring: "{name}: {course} è valido fino al {date}.",
    fields: { department: "reparto", location: "sede", jobTitle: "qualifica", managerId: "responsabile gerarchico" },
    footer: "Riceve questo messaggio per la regola «{rule}».",
    open: "Apri l’accademia",
    empty: "—",
  },
  et: {
    person_new: "{name} on organisatsioonis uus.",
    field_changed: "{name}: {field} on nüüd {value}.",
    round_overdue: "{name}: kursuse {course} tähtaeg oli {date}.",
    evidence_expiring: "{name}: kursuse {course} tõend kehtib kuni {date}.",
    fields: { department: "osakond", location: "asukoht", jobTitle: "ametinimetus", managerId: "vahetu juht" },
    footer: "Saate selle teate reegli „{rule}“ tõttu.",
    open: "Ava Academy",
    empty: "—",
  },
} satisfies Record<TextLocale, object>;
const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
function ruleMail(
  to: { email: string; locale: Locale | null },
  { rule, organisation, webUrl }: RuleRun,
  s: Subject,
  managerName: string | null,
): Mail {
  const locale = to.locale ?? "en";
  const words = copy[textLocale(locale)];
  const fill = (text: string, vars: Record<string, string>) =>
    text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");
  const value = s.field === "managerId" ? managerName : s.value;
  const message = fill(words[rule.trigger.type], {
    name: s.person.name,
    course: s.course ?? "",
    value: value || words.empty,
    field: s.field ? words.fields[s.field as keyof typeof words.fields] : "",
    date: s.date ? mailDayIn(s.date, locale, s.zone ?? platformTimeZone()) : "",
  });
  const footer = fill(words.footer, { rule: rule.name });
  return {
    to: to.email,
    subject: `${organisation}: ${rule.name}`,
    text: `${message}\n\n${words.open}: ${webUrl}\n\n${footer}`,
    html: `<p>${escape(message)}</p><p><a href="${escape(webUrl)}">${escape(words.open)}</a></p><p>${escape(footer)}</p>`,
  };
}

type Result = { action: RuleAction["type"]; result: string };

/**
 * One run of a rule over its subjects: the organisation's name and the portal's address for the mails, the
 * mails of the subject at hand (sent after the transaction), and who must sign in again.
 */
interface RuleRun {
  rule: StoredRule;
  organisation: string;
  webUrl: string;
  mails: Mail[];
  signOut: Set<string>;
}

type ActionOf<T extends RuleAction["type"]> = Extract<RuleAction, { type: T }>;

/** Runs one rule's actions on one subject inside the tenant's transaction; mails go out after it. */
async function act(tx: Tx, run: RuleRun, s: Subject): Promise<Result[]> {
  const results: Result[] = [];
  for (const a of run.rule.actions) {
    if (a.type === "add_to_team") results.push(await addToTeam(tx, run, s, a));
    else if (a.type === "assign_course") results.push(await assignCourse(tx, run, s, a));
    else if (a.type === "set_status") {
      results.push({ action: a.type, result: await presetEngagement(tx, s.person.id, a.engagement) });
    } else results.push(await notify(tx, run, s, a));
  }
  return results;
}

/** Adds the person to a manual team; a team that gives a role only for a rule whose maker may give it now. */
async function addToTeam(tx: Tx, { rule, signOut }: RuleRun, s: Subject, a: ActionOf<"add_to_team">): Promise<Result> {
  const [team] = await tx<
    { source: string; grantsRole: Role | null }[]
  >`select source, grants_role from teams where id = ${a.teamId} for update`;
  if (!team || team.source !== "manual") {
    return { action: a.type, result: "team_unavailable" };
  }
  // A team that gives a role is filled only by a rule of someone who may give it now:
  // a rule made before that check, or one whose maker lost the right, adds nobody to it.
  if (team.grantsRole) {
    const [maker] = await tx<
      { roles: Role[] }[]
    >`select u.roles from automation_rules r join users u on u.id = r.created_by
          where r.id = ${rule.id} and u.erased_at is null and u.suspended_at is null`;
    if (!maker || !can(maker, "manageOrg")) {
      return { action: a.type, result: "team_gives_role" };
    }
  }
  const [added] =
    await tx`insert into team_members (tenant_id, team_id, user_id) values (${rule.tenantId}, ${a.teamId}, ${s.person.id}) on conflict do nothing returning user_id`;
  if (
    added &&
    team.grantsRole &&
    (await grantRole(
      tx,
      { tenantId: rule.tenantId, teamId: a.teamId, role: team.grantsRole, userId: s.person.id },
      { via: `rule:${rule.id}` },
    ))
  )
    signOut.add(s.person.id);
  if (added) await reconcile(tx, rule.tenantId, { teamId: a.teamId });
  return { action: a.type, result: added ? "added" : "already" };
}

/** Assigns an open course, due within the action's days when it sets some. */
async function assignCourse(tx: Tx, { rule }: RuleRun, s: Subject, a: ActionOf<"assign_course">): Promise<Result> {
  const [course] =
    await tx`select id from courses where id = ${a.courseId} and status <> 'archived' and deactivated_at is null`;
  if (!course) {
    return { action: a.type, result: "course_unavailable" };
  }
  // Within N days: until 24:00 of the Nth day in the person's zone (ADR 0535, W2).
  const due = a.dueDays ? memberDaysAheadSql(tx, tx`${a.dueDays}`, tx`${s.person.id}::uuid`) : tx`null::timestamptz`;
  const [enrolled] = await tx`insert into course_enrollments (tenant_id, course_id, user_id, source, due_at)
        values (${rule.tenantId}, ${a.courseId}, ${s.person.id}, 'assigned', ${due}) on conflict (course_id, user_id) do nothing returning user_id`;
  return { action: a.type, result: enrolled ? "assigned" : "already" };
}

/** Mails the action's recipients about the subject; their mails join the run's. */
async function notify(tx: Tx, run: RuleRun, s: Subject, a: ActionOf<"notify">): Promise<Result> {
  // A notification drawn from the person's data: none while they restrict reminders (ADR 0297).
  if (await restricts(tx, s.person.id, "reminders")) {
    return { action: a.type, result: "restricted" };
  }
  const to =
    a.to === "person"
      ? tx`u.id = ${s.person.id}`
      : a.to === "manager"
        ? tx`u.id = (select manager_id from users where id = ${s.person.id})`
        : a.to === "admins"
          ? tx`u.roles && array['global_admin', 'org_admin', 'hr']`
          : s.teamId
            ? tx`u.id in (select user_id from team_leads where team_id = ${s.teamId})`
            : tx`u.id in (select l.user_id from team_leads l join team_members m on m.team_id = l.team_id where m.user_id = ${s.person.id})`;
  const recipients = await tx<{ email: string; locale: Locale | null }[]>`select u.email, u.locale from users u
        where ${to} and not u.external and u.erased_at is null and u.suspended_at is null and (u.id <> ${s.person.id} or ${a.to === "person"})`;
  const [manager] =
    s.field === "managerId" && s.value
      ? await tx<{ name: string }[]>`select name from users where id = ${s.value}::uuid`
      : [];
  for (const r of recipients) run.mails.push(ruleMail(r, run, s, manager?.name ?? null));
  return { action: a.type, result: recipients.length ? `sent:${recipients.length}` : "no_recipient" };
}

const Stored = z.object({ trigger: RuleTrigger, conditions: z.array(RuleCondition), actions: z.array(RuleAction) });
/** A rule's row with its trigger, conditions and actions parsed. */
export function storedRule(row: {
  id: string;
  tenantId: string;
  name: string;
  enabled: boolean;
  trigger: unknown;
  conditions: unknown;
  actions: unknown;
  activeSince: Date;
}): StoredRule {
  return { ...row, ...Stored.parse(row) };
}

/** What a rule's run needs besides the rule: the database, the mailer, the portal's address, sign-outs. */
export interface RuleServices {
  sql: Sql;
  mailer: Mailer;
  webUrl: string;
  revoke: (userIds: string[]) => Promise<void>;
}

/** Runs one rule on what is pending for it, at most a bounded number of subjects per call. */
export async function runRule(
  { sql, mailer, webUrl, revoke }: RuleServices,
  tenantId: string,
  ruleId: string,
  now = new Date(),
): Promise<number> {
  const outcome = await withTenant(sql, { tenantId }, async (tx) => {
    const [row] = await tx<
      Parameters<typeof storedRule>[0][]
    >`select id, tenant_id, name, enabled, trigger, conditions, actions, active_since
      from automation_rules where id = ${ruleId} for update skip locked`;
    if (!row?.enabled) return null;
    const rule = storedRule(row);
    const [org] = await tx<{ name: string }[]>`select name from tenants where id = ${tenantId}`;
    const mails: { runId: string; mail: Mail }[] = [];
    const signOut = new Set<string>();
    let count = 0;
    for (const s of (await pending(tx, rule, now)).slice(0, CAP)) {
      const own: Mail[] = [];
      let details: Result[];
      let state: "done" | "skipped" = "done";
      try {
        details = await tx.savepoint((sp) =>
          act(sp as unknown as Tx, { rule, organisation: org?.name ?? "", webUrl, mails: own, signOut }, s),
        );
      } catch {
        details = [{ action: rule.actions[0]!.type, result: "error" }];
        state = "skipped";
        own.length = 0;
      }
      const [run] = await tx<
        { id: string }[]
      >`insert into automation_rule_runs (tenant_id, rule_id, subject_key, user_id, outcome, details)
        values (${tenantId}, ${rule.id}, ${s.key}, ${s.person.id}, ${state}, ${tx.json(details)}) on conflict (rule_id, subject_key) do nothing returning id`;
      if (!run) continue;
      for (const mail of own) mails.push({ runId: run.id, mail });
      count++;
    }
    await tx`update automation_rules set last_run_at = ${now} where id = ${rule.id}`;
    if (count)
      await audit(tx, {
        tenantId,
        actorId: null,
        action: "rule.ran",
        target: `rule:${rule.id}`,
        details: { subjects: count },
      });
    return { count, mails, signOut: [...signOut] };
  });
  if (!outcome) return 0;
  await revoke(outcome.signOut);
  // Notifications are sent once; a failed one is noted in the log and not repeated.
  for (const { runId, mail } of outcome.mails) {
    try {
      await mailer.send(mail);
    } catch {
      await withTenant(
        sql,
        { tenantId },
        (tx) => tx`update automation_rule_runs set outcome = 'failed',
        details = details || ${tx.json([{ action: "notify", result: "mail_failed" }])} where id = ${runId}`,
      );
    }
  }
  return outcome.count;
}

/** Members of rule teams follow their conditions; leaving people lose the team's role and open rounds. */
export async function syncRuleTeams(tx: Tx, tenantId: string, teamId?: string): Promise<string[]> {
  const teams = await tx<
    { id: string; ruleConditions: unknown; grantsRole: Role | null }[]
  >`select id, rule_conditions, grants_role from teams
    where source = 'rule' ${teamId ? tx`and id = ${teamId}` : tx``} for update`;
  if (!teams.length) return [];
  const everyone = await tx<Person[]>`${people(tx)}`;
  const changed = new Set<string>();
  for (const t of teams) {
    const conditions = z.array(RuleCondition).parse(t.ruleConditions);
    const want = new Set(everyone.filter((p) => matches(p, conditions)).map((p) => p.id));
    const current = (await tx<{ userId: string }[]>`select user_id from team_members where team_id = ${t.id}`).map(
      (m) => m.userId,
    );
    for (const id of current.filter((x) => !want.has(x))) {
      await tx`delete from team_members where team_id = ${t.id} and user_id = ${id}`;
      if (await withdrawRole(tx, t.id, id, { via: "rule_team" })) changed.add(id);
      await reconcile(tx, tenantId, { userId: id });
    }
    for (const id of [...want].filter((x) => !current.includes(x))) {
      await tx`insert into team_members (tenant_id, team_id, user_id, source) values (${tenantId}, ${t.id}, ${id}, 'sync') on conflict do nothing`;
      if (
        t.grantsRole &&
        (await grantRole(tx, { tenantId, teamId: t.id, role: t.grantsRole, userId: id }, { via: "rule_team" }))
      )
        changed.add(id);
    }
    await reconcile(tx, tenantId, { teamId: t.id });
    await tx`update teams set synced_at = now(), sync_error = null where id = ${t.id}`;
  }
  return [...changed];
}

/** The hourly sweep: rule teams, then every enabled rule; old changes are dropped. */
export async function runAutomation(
  sql: Sql,
  mailer: Mailer,
  webUrl: string,
  revoke: (userIds: string[]) => Promise<void>,
  now = new Date(),
): Promise<number> {
  const tenants = await sql<{ tenantId: string }[]>`select distinct tenant_id from teams where source = 'rule'
    union select distinct tenant_id from automation_rules where enabled`;
  let total = 0;
  for (const { tenantId } of tenants) {
    await revoke(await withTenant(sql, { tenantId }, (tx) => syncRuleTeams(tx, tenantId)));
    const rules = await withTenant(
      sql,
      { tenantId },
      (tx) => tx<{ id: string }[]>`select id from automation_rules where enabled order by created_at, id`,
    );
    for (const r of rules) total += await runRule({ sql, mailer, webUrl, revoke }, tenantId, r.id, now);
  }
  await sql`delete from employment_changes where changed_at < ${new Date(now.getTime() - 90 * 86_400_000)}`;
  return total;
}

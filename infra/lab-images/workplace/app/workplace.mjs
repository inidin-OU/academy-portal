import { join } from "node:path";
import { getMeta, nowIso, openDb, reset, setMeta } from "./db.mjs";
import { personaAnswers } from "./invitations.mjs";
import { receiveMail } from "./mail.mjs";
import { addContact, addFile, createEvent } from "./office.mjs";
import { listScenarios, loadScenario } from "./scenario.mjs";
import { attachReactions, fill, fireScheduled } from "./reactions.mjs";
import { localDay, localToUtc } from "./time.mjs";

/*
 * One workplace (ADR 0549, 0553): its SQLite file, the chosen scenario and that scenario's start state.
 * "Reload" puts the start state back without restarting the session; events of the scenario come in
 * at their minute (`at`), when a trainer fires them (`manual`) or as a reaction (`on`, reactions.mjs).
 */

export const DATA_DIR = process.env.WORKPLACE_DATA || "/workspace/.data/workplace";
export const PROJECT_SCENARIOS = process.env.WORKPLACE_SCENARIOS || "/workspace/scenarios";

export class Workplace {
  /** @param {{ dataDir?: string, projectDir?: string, dbFile?: string }} opts */
  constructor(opts = {}) {
    this.projectDir = opts.projectDir ?? PROJECT_SCENARIOS;
    this.db = openDb(opts.dbFile ?? join(opts.dataDir ?? DATA_DIR, "workplace.db"));
    this.scenario = null;
    this.warnings = [];
    this.errors = [];
    attachReactions(this);
  }

  scenarios() {
    return listScenarios(this.projectDir);
  }

  /** The scenario chosen before, or the first there is; its start state when the data is still empty. */
  async open() {
    const name = getMeta(this.db, "scenario") ?? process.env.WORKPLACE_SCENARIO ?? this.scenarios()[0]?.name;
    if (!name) return this;
    const loaded = await loadScenario(name, this.projectDir);
    this.errors = loaded.errors;
    this.warnings = loaded.warnings;
    if (!loaded.scenario) return this;
    this.scenario = loaded.scenario;
    if (!getMeta(this.db, "startedAt")) this.seed();
    return this;
  }

  /** The scenario (this one or another) checked and, when it is fine, its start state put back. */
  async reload(name = getMeta(this.db, "scenario") ?? this.scenario?.name) {
    const loaded = await loadScenario(name, this.projectDir);
    if (!loaded.scenario) return { ok: false, errors: loaded.errors, warnings: loaded.warnings };
    this.scenario = loaded.scenario;
    this.errors = [];
    this.warnings = loaded.warnings;
    reset(this.db, []);
    this.seed();
    return { ok: true, errors: [], warnings: loaded.warnings };
  }

  /** The next scenario in the list (for the lab's button, which takes no argument). */
  async next() {
    const all = this.scenarios();
    const at = all.findIndex((s) => s.name === this.scenario?.name);
    return this.reload(all[(at + 1) % all.length]?.name);
  }

  seed() {
    const s = this.scenario;
    const now = new Date();
    this.db.exec("begin");
    try {
      setMeta(this.db, "scenario", s.name);
      setMeta(this.db, "startedAt", now.toISOString());
      setMeta(this.db, "harness", s.harness);
      setMeta(this.db, "conversation", []);
      for (const p of Object.values(s.personas)) if (p.email !== s.me.email) addContact(this, p);
      for (const c of s.seed.contacts) addContact(this, c);
      for (const m of s.seed.mails) this.mailIn(m, new Date(now.getTime() + m.at * 60_000), now);
      for (const a of s.seed.events) this.addAppointment(a, now);
      for (const f of s.seed.files) addFile(this, f, "scenario");
      this.db.exec("commit");
    } catch (err) {
      this.db.exec("rollback");
      throw err;
    }
  }

  /** An appointment of the scenario (day from today, local times) as start and end in UTC. */
  timesOf(a, now = new Date()) {
    const zone = this.scenario.timeZone;
    const day = typeof a.day === "number" ? localDay(zone, now, a.day) : a.day;
    const start = localToUtc(day, a.start, zone);
    const end = a.end ? localToUtc(day, a.end, zone) : new Date(Date.parse(start) + a.duration * 60_000).toISOString();
    return { start, end };
  }

  addAppointment(a, now = new Date()) {
    return createEvent(this, { ...a, ...this.timesOf(a, now) }, "scenario");
  }

  /** A mail of the scenario into the inbox; one with an invitation carries its appointment's times. */
  mailIn(m, at = new Date(), now = new Date(), vars = {}) {
    const invitation = m.invitation && {
      title: m.invitation.title,
      location: m.invitation.location,
      ...this.timesOf(m.invitation, now),
      organizer: m.from,
      status: "pending",
    };
    const mail = { ...m, subject: fill(m.subject, vars), body: fill(m.body, vars), invitation };
    return receiveMail(this, { ...mail, atIso: at.toISOString() }, "scenario");
  }

  startedAt() {
    return new Date(getMeta(this.db, "startedAt") ?? nowIso());
  }

  fired() {
    return new Set(
      this.db
        .prepare("select name from fired")
        .all()
        .map((r) => r.name),
    );
  }

  /**
   * Fires an event of the scenario now: its mail arrives, its file or appointment is there, a persona
   * answers the invitation that set it off (`answer`). `payload` is what set off a reaction.
   */
  fire(name, payload = {}) {
    const e = this.scenario?.events.find((x) => x.name === name);
    if (!e) return { ok: false, error: `no event ${name}` };
    if (e.answer && payload.eventId) personaAnswers(this, { ...payload, answer: e.answer });
    if (e.mail) this.mailIn(e.mail, new Date(), new Date(), payload.vars);
    if (e.file) addFile(this, e.file, "scenario");
    if (e.appointment) this.addAppointment(e.appointment);
    this.db
      .prepare("insert into fired (name, at) values (?, ?) on conflict (name) do update set at = excluded.at")
      .run(name, nowIso());
    return { ok: true, name, title: e.title };
  }

  /** The first manual event not fired yet. */
  fireNext() {
    const done = this.fired();
    const next = this.scenario?.events.find((e) => e.manual && !done.has(e.name));
    return next ? this.fire(next.name) : { ok: false, error: "no manual event left" };
  }

  /** Events whose minute has come and that haven't fired, and reactions whose delay is over. */
  fireDue(now = new Date()) {
    if (!this.scenario) return [];
    const minutes = (now.getTime() - this.startedAt().getTime()) / 60_000;
    const done = this.fired();
    const timed = this.scenario.events
      .filter((e) => e.at !== null && e.at <= minutes && !done.has(e.name))
      .map((e) => this.fire(e.name));
    return [...timed, ...fireScheduled(this, now)];
  }

  /** The scenario's events for the trainer's buttons (ADR 0553): name, title, how they come, fired or not. */
  eventsView() {
    const fired = new Map(
      this.db
        .prepare("select name, at from fired")
        .all()
        .map((r) => [r.name, r.at]),
    );
    return (this.scenario?.events ?? []).map((e) => ({
      name: e.name,
      title: e.title,
      manual: e.manual,
      at: e.at,
      on: !!e.on,
      fired: fired.has(e.name),
      firedAt: fired.get(e.name) ?? null,
    }));
  }

  status() {
    const s = this.scenario;
    const done = this.fired();
    return {
      scenario: s && {
        name: s.name,
        title: s.title,
        description: s.description,
        task: s.task,
        language: s.language,
        company: s.company,
        domain: s.domain,
        timeZone: s.timeZone,
        model: s.model,
        me: s.me,
        defaultHarness: s.harness,
        events: s.events.map((e) => ({
          name: e.name,
          title: e.title,
          at: e.at,
          manual: e.manual,
          fired: done.has(e.name),
        })),
      },
      harness: getMeta(this.db, "harness") ?? s?.harness ?? "H4",
      startedAt: getMeta(this.db, "startedAt"),
      scenarios: this.scenarios().map(({ name, title }) => ({ name, title })),
      errors: this.errors,
      warnings: this.warnings,
    };
  }
}

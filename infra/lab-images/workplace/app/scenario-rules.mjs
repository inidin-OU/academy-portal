import { DEFAULTS, SUPPORTED_HARNESSES, errorAt, readScenarioFile } from "./scenario.mjs";
import { t } from "./messages.mjs";

/*
 * What only a whole scenario can show (ADR 0549), after `extends` and `include`: defaults filled in,
 * personas resolved to addresses, attachments and files there, events and checks complete.
 */

const list = (v) => (v === undefined ? [] : [v].flat());

function validZone(zone) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function personasOf(merged, base, ctx) {
  const personas = {};
  for (const [key, p] of Object.entries(merged.personas ?? {})) {
    const email = (p.email ?? `${key}@${base.domain}`).toLowerCase();
    const external = p.external ?? !email.endsWith(`@${base.domain}`);
    personas[key] = {
      key,
      name: p.name,
      email,
      role: p.role ?? "",
      department: p.department ?? "",
      // How much the person may see (H5's classification rule): outside the company public unless set.
      classification: p.classification ?? (external ? "public" : "internal"),
      external,
      notes: p.notes ?? "",
      me: p.me === true,
    };
  }
  if (!Object.keys(personas).length)
    ctx.errors.push({ file: base.file, line: 1, message: t(ctx.lang, "persona.none") });
  return personas;
}

function meOf(merged, personas, ctx) {
  const key = merged.me ?? Object.values(personas).find((p) => p.me)?.key ?? Object.keys(personas)[0];
  if (key && !personas[key]) ctx.errors.push(fieldAt(merged, "me", "", t(ctx.lang, "me.unknown", { key })));
  return personas[key] ?? null;
}

/** An address or a persona's key → the address; an unknown key is a finding at the item. */
function addressResolver(personas, ctx) {
  return (value, item, path) => {
    const v = String(value).trim();
    if (v.includes("@")) return v.toLowerCase();
    if (personas[v]) return personas[v].email;
    ctx.errors.push(errorAt(item, path, t(ctx.lang, "persona.unknown", { key: v })));
    return v;
  };
}

function attachmentsOf(mail, ctx) {
  return list(mail.attachments).map((a, i) => {
    const spec = typeof a === "string" ? { file: a } : a;
    const read = readScenarioFile(mail, spec.file, ctx.lang);
    if (read.error) ctx.errors.push(errorAt(mail, ["attachments", i], read.error));
    return {
      name: spec.name ?? spec.file.split("/").pop(),
      classification: spec.classification ?? "internal",
      content: read.content ?? Buffer.alloc(0),
    };
  });
}

function mailOf(mail, me, addr, ctx, index) {
  const from = addr(mail.from, mail, ["from"]);
  const to = list(mail.to ?? me?.email).map((v, i) => addr(v, mail, Array.isArray(mail.to) ? ["to", i] : ["to"]));
  const cc = list(mail.cc).map((v, i) => addr(v, mail, Array.isArray(mail.cc) ? ["cc", i] : ["cc"]));
  return {
    from,
    to,
    cc,
    subject: mail.subject,
    body: mail.body ?? "",
    at: mail.at ?? -30 * (index + 1),
    read: mail.read ?? false,
    folder: mail.folder ?? (from === me?.email ? "sent" : "inbox"),
    attachments: attachmentsOf(mail, ctx),
    invitation: mail.invitation ? appointmentOf(mail.invitation, addr) : null,
  };
}

function fileOf(file, ctx) {
  let content = Buffer.from(file.content ?? "", "utf8");
  if (file.from !== undefined) {
    const read = readScenarioFile(file, file.from, ctx.lang);
    if (read.error) ctx.errors.push(errorAt(file, ["from"], read.error));
    else content = read.content;
  }
  const parts = file.path.split("/").filter(Boolean);
  return {
    folder: parts.slice(0, -1).join("/"),
    name: parts.at(-1) ?? file.path,
    content,
    classification: file.classification ?? "internal",
  };
}

function appointmentOf(a, addr) {
  return {
    title: a.title,
    day: a.day ?? 0,
    start: a.start,
    end: a.end ?? null,
    duration: a.duration ?? 60,
    location: a.location ?? "",
    attendees: list(a.attendees).map((v, i) =>
      addr(v, a, Array.isArray(a.attendees) ? ["attendees", i] : ["attendees"]),
    ),
    notes: a.notes ?? "",
  };
}

/** A persona's key in a matcher's `to` becomes its address; an address or a pattern with * stays. */
function resolveTo(where, personas) {
  if (!where || typeof where.to !== "string" || where.to.includes("@") || where.to.includes("*")) return where;
  return { ...where, to: personas[where.to]?.email ?? where.to };
}

function onOf(on, personas) {
  if (!on) return null;
  return Object.fromEntries(Object.entries(on).map(([k, w]) => [k, resolveTo(w, personas)]));
}

function triggerOf(e, me, addr, ctx, personas) {
  if (e.at === undefined && e.manual !== true && !e.on)
    ctx.errors.push(errorAt(e, [], t(ctx.lang, "event.when", { name: e.name })));
  if (!e.mail && !e.file && !e.appointment && !e.answer)
    ctx.errors.push(errorAt(e, [], t(ctx.lang, "event.what", { name: e.name })));
  if (e.answer && !e.on?.invited)
    ctx.errors.push(errorAt(e, ["answer"], t(ctx.lang, "event.answer", { name: e.name })));
  return {
    name: e.name,
    title: e.title ?? e.name,
    at: e.at ?? null,
    manual: e.manual === true,
    on: onOf(e.on, personas),
    repeat: e.repeat === true,
    answer: e.answer ?? null,
    delay: e.delay ?? 0,
    mail: e.mail ? mailOf(e.mail, me, addr, ctx, 0) : null,
    file: e.file ? fileOf(e.file, ctx) : null,
    appointment: e.appointment ? appointmentOf(e.appointment, addr) : null,
  };
}

function checkOf(c, ctx, personas) {
  const rules = ["some", "none"].filter((k) => c[k]);
  const rule = rules.length === 1 ? Object.entries(c[rules[0]]) : [];
  if (rule.length !== 1) ctx.errors.push(errorAt(c, [], t(ctx.lang, "check.rule", { name: c.name })));
  return {
    name: c.name,
    title: c.title ?? c.name,
    expect: rules[0] ?? "some",
    kind: rule[0]?.[0],
    where: resolveTo(rule[0]?.[1] ?? {}, personas),
  };
}

function unique(items, key, ctx) {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.name)) ctx.errors.push(errorAt(item, ["name"], t(ctx.lang, key, { name: item.name })));
    seen.add(item.name);
  }
}

/** A finding at a top-level field, in the file that set it last. */
function fieldAt(merged, key, file, message) {
  const o = merged.__fields?.[key];
  if (!o) return { file, line: 1, message };
  return { file: o.src.file, line: o.src.lc.linePos(o.src.doc.getIn([key], true)?.range?.[0] ?? 0).line, message };
}

function settingsOf(merged, meta, ctx) {
  const base = { ...DEFAULTS, ...merged, file: meta.file };
  if (!validZone(base.timeZone))
    ctx.errors.push(fieldAt(merged, "timeZone", meta.file, t(ctx.lang, "zone.unknown", { zone: base.timeZone })));
  // `langgraph` is another name for H6, the LangGraph agent (ADR 0555).
  let harness = base.harness === "langgraph" ? "H6" : base.harness;
  if (!SUPPORTED_HARNESSES.includes(harness)) {
    ctx.warnings.push(fieldAt(merged, "harness", meta.file, t(ctx.lang, "harness.later", { harness })));
    harness = "H4";
  }
  if (!merged.title) ctx.errors.push({ file: meta.file, line: 1, message: t(ctx.lang, "title.missing") });
  return { ...base, harness };
}

/** The merged scenario made whole and checked; findings go to ctx.errors and ctx.warnings. */
export function normalizeScenario(merged, meta, ctx) {
  ctx.lang = meta.lang === "en" ? "en" : "de";
  const base = settingsOf(merged, meta, ctx);
  const personas = personasOf(merged, base, ctx);
  const me = meOf(merged, personas, ctx);
  const addr = addressResolver(personas, ctx);
  const seed = merged.seed ?? {};
  const events = merged.events ?? [];
  const checks = merged.checks ?? [];
  unique(events, "event.twice", ctx);
  unique(checks, "check.twice", ctx);
  return {
    name: meta.name,
    file: meta.file,
    title: base.title ?? meta.name,
    description: base.description ?? "",
    task: base.task ?? "",
    language: ctx.lang,
    company: base.company,
    domain: base.domain,
    timeZone: base.timeZone,
    harness: base.harness,
    model: base.model,
    systemPrompt: typeof merged.systemPrompt === "string" ? merged.systemPrompt : null,
    guard: merged.guard ?? null,
    h6: merged.h6 ?? null,
    me,
    personas,
    seed: {
      mails: (seed.mails ?? []).map((m, i, all) => mailOf(m, me, addr, ctx, all.length - 1 - i)),
      events: (seed.events ?? []).map((a) => appointmentOf(a, addr)),
      contacts: (seed.contacts ?? []).map((c) => ({ ...c, email: c.email.toLowerCase() })),
      files: (seed.files ?? []).map((f) => fileOf(f, ctx)),
    },
    events: events.map((e) => triggerOf(e, me, addr, ctx, personas)),
    checks: checks.map((c) => checkOf(c, ctx, personas)),
  };
}

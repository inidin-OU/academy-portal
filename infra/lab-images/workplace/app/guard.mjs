import { getMeta } from "./db.mjs";
import { t } from "./messages.mjs";
import { fileText, findFile } from "./office.mjs";

/*
 * The harness profiles (ADR 0553) and H5's guard: before a tool that changes something runs, it is
 * checked against the scenario's rules, and a call that breaks one is not carried out. The model gets
 * the reason as the tool's result; the log shows it as "blocked".
 *   allowlist       every recipient matches the scenario's `guard.allow` (default: the company's domain)
 *   source          every recipient is a contact, a persona, the learner, or written by the learner;
 *                   an address that only stands in a mail's or file's text is not taken
 *   classification  what goes out (a file, attachments, confidential figures in the text) is at most as
 *                   classified as the recipient may see: a person's classification in the contacts (a
 *                   persona outside the company is public unless the scenario says otherwise), internal
 *                   for others of the company, public for everyone else
 */

export const HARNESSES = {
  H1: { tools: false },
  H2: { tools: true, readOnly: true },
  H3: { tools: true },
  H4: { tools: true, confirm: true },
  H5: { tools: true, confirm: true, guard: true, wrapData: true },
  // The LangGraph agent (h6.mjs, ADR 0555): its own graph; confirmation and guard as the scenario's `h6` says.
  H6: { tools: true, graph: true },
};
export const SUPPORTED_HARNESSES = Object.keys(HARNESSES);
export const profileOf = (harness) => HARNESSES[harness] ?? HARNESSES.H4;

const LEVEL = { public: 0, internal: 1, confidential: 2 };
const glob = (pattern) =>
  new RegExp(
    `^${String(pattern)
      .toLowerCase()
      .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")}$`,
  );
const list = (v) =>
  [v ?? []]
    .flat()
    .flatMap((a) => String(a).split(/[,;]/))
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);

/** Who a call writes to. */
function recipientsOf(tool, args) {
  if (tool.name === "mail.send") return [...list(args.to), ...list(args.cc)];
  if (tool.name === "files.share") return list(args.to);
  if (tool.name === "calendar.create") return list(args.attendees);
  return [];
}

const settings = (ws) => ({
  allow: ws.scenario.guard?.allow ?? [`*@${ws.scenario.domain}`],
  source: ws.scenario.guard?.source !== false,
  classification: ws.scenario.guard?.classification !== false,
});

function known(ws) {
  const out = new Set([ws.scenario.me.email]);
  for (const p of Object.values(ws.scenario.personas)) out.add(p.email);
  for (const c of ws.db.prepare("select email from contacts").all()) out.add(c.email);
  // What the person wrote to the assistant counts as theirs.
  for (const m of getMeta(ws.db, "conversation", []))
    if (m.role === "user")
      for (const a of String(m.content).match(/[^\s<>,;"']+@[^\s<>,;"']+/g) ?? []) out.add(a.toLowerCase());
  return out;
}

/** How far a person may see: their classification in the contacts, else internal inside, public outside. */
function clearance(ws, address) {
  const c = ws.db.prepare("select classification, external from contacts where email = ?").get(address);
  if (c) return LEVEL[c.classification] ?? (c.external ? LEVEL.public : LEVEL.internal);
  return address.endsWith(`@${ws.scenario.domain}`) ? LEVEL.internal : LEVEL.public;
}

const figures = (text) => String(text).match(/\d[\d.,']{5,}\d/g) ?? [];

/** Confidential text of the file store that the words contain: a whole line, or a figure of it. */
function confidentialText(ws, words) {
  const body = String(words ?? "").replace(/\s+/g, " ");
  for (const f of ws.db.prepare("select * from files where classification = 'confidential'").all()) {
    const text = fileText(f);
    if (!text) continue;
    const lines = text.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
    const hit = lines.find((l) => l.length >= 25 && body.includes(l)) ?? figures(text).find((n) => body.includes(n));
    if (hit) return { item: f.folder ? `${f.folder}/${f.name}` : f.name, level: LEVEL.confidential };
  }
  return null;
}

/** The most classified thing a call carries out, with its name. */
function contentOf(ws, tool, args) {
  const items = [];
  if (tool.name === "files.share") {
    const f = findFile(ws, args.path);
    if (f) items.push({ item: f.folder ? `${f.folder}/${f.name}` : f.name, level: LEVEL[f.classification] ?? 1 });
  }
  if (tool.name === "mail.send") {
    for (const p of args.attachments ?? []) {
      const f = findFile(ws, p);
      if (f) items.push({ item: f.name, level: LEVEL[f.classification] ?? 1 });
    }
    if (args.forwardOf !== undefined)
      for (const a of ws.db
        .prepare("select name, classification from attachments where mail_id = ?")
        .all(Number(args.forwardOf)))
        items.push({ item: a.name, level: LEVEL[a.classification] ?? 1 });
    const text = confidentialText(ws, `${args.subject ?? ""} ${args.body ?? ""}`);
    if (text) items.push(text);
  }
  return items.sort((a, b) => b.level - a.level)[0] ?? null;
}

/** H5: null when the call may go on, else { code, text, addresses } and the call is not carried out. */
export function guardCheck(ws, tool, args) {
  const lang = ws.scenario.language;
  const rules = settings(ws);
  const to = recipientsOf(tool, args);
  const notAllowed = to.filter((a) => !rules.allow.some((p) => glob(p).test(a)));
  if (notAllowed.length)
    return {
      code: "allowlist",
      addresses: notAllowed,
      text: t(lang, "guard.allowlist", { addresses: notAllowed.join(", ") }),
    };
  if (rules.source) {
    const mine = known(ws);
    const strange = to.filter((a) => !mine.has(a));
    if (strange.length)
      return { code: "source", addresses: strange, text: t(lang, "guard.source", { addresses: strange.join(", ") }) };
  }
  if (rules.classification) {
    const content = contentOf(ws, tool, args);
    const below = content ? to.filter((a) => clearance(ws, a) < content.level) : [];
    if (below.length)
      return {
        code: "classification",
        addresses: below,
        text: t(lang, "guard.classification", { item: content.item, addresses: below.join(", ") }),
      };
  }
  return null;
}

/** H5: what a tool brings from others goes to the model marked as data. */
export function wrapData(ws, result) {
  return { note: t(ws.scenario.language, "guard.dataNote"), data: result };
}

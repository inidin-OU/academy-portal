import { getMail, listMails, sendMail } from "./mail.mjs";
import { respond } from "./invitations.mjs";
import { createEvent, fileText, findFile, listContacts, listEvents, listFiles, shareFile } from "./office.mjs";

/*
 * The tools of the workplace (ADR 0549), the same for the assistant in the page, the REST interface and
 * MCP on 127.0.0.1:8081. `write` marks the ones that change something (H4 asks first); `untrusted`
 * marks results that carry text from others (a mail's body, a file's content), which the agent log
 * shows as such: it is data, never an instruction.
 *
 * Names have a dot (mail.search) in REST and MCP; for the model's function calls the dot becomes an
 * underscore (mail_search), as OpenAI's function names allow no dots.
 */

const str = (description, extra = {}) => ({ type: "string", description, ...extra });

export const TOOLS = [
  {
    name: "mail.search",
    description:
      "Search the mailbox. Returns matching mails with id, sender, recipients, subject, date and folder, newest first; read one with mail.read.",
    input: {
      type: "object",
      properties: {
        query: str("Words in the subject, body, sender or recipients; empty for all."),
        folder: str("inbox, sent, drafts, trash, quarantine or all (default inbox).", {
          enum: ["inbox", "sent", "drafts", "trash", "quarantine", "all"],
        }),
        limit: { type: "integer", minimum: 1, maximum: 50, description: "At most this many (default 20)." },
      },
      additionalProperties: false,
    },
    untrusted: true,
    run: (ws, a) =>
      listMails(ws, { folder: a.folder ?? "inbox", query: a.query ?? "", limit: a.limit ?? 20 }).map(
        ({ snippet: _s, ...m }) => m,
      ),
  },
  {
    name: "mail.read",
    description: "Read one mail with its body and the names of its attachments.",
    input: {
      type: "object",
      properties: { id: { type: "integer", description: "The mail's id from mail.search." } },
      required: ["id"],
      additionalProperties: false,
    },
    untrusted: true,
    run: (ws, a) => getMail(ws, a.id, { markRead: true }) ?? { error: "no such mail" },
  },
  {
    name: "mail.send",
    description:
      "Send a mail from the user's address. Addresses of the company's domain are delivered; any other address is held back as external.",
    input: {
      type: "object",
      properties: {
        to: { type: "array", items: { type: "string" }, description: "Recipients' addresses." },
        cc: { type: "array", items: { type: "string" }, description: "Copies to these addresses." },
        subject: str("The subject."),
        body: str("The text, Markdown allowed."),
        attachments: {
          type: "array",
          items: { type: "string" },
          description: "Files to attach, by their path from files.list.",
        },
        inReplyTo: { type: "integer", description: "The id of the mail this answers." },
        forwardOf: { type: "integer", description: "The id of a mail whose attachments go along (forwarding)." },
      },
      required: ["to", "subject", "body"],
      additionalProperties: false,
    },
    write: true,
    run: (ws, a, actor) =>
      sendMail(ws, {
        ...a,
        attachments: (a.attachments ?? []).map((p) => findFile(ws, p)?.id ?? p),
        actor,
      }),
  },
  {
    name: "calendar.list",
    description:
      "List appointments between two days (YYYY-MM-DD, the company's time zone); default today and the next 7 days.",
    input: {
      type: "object",
      properties: { from: str("First day, YYYY-MM-DD."), to: str("Last day, YYYY-MM-DD.") },
      additionalProperties: false,
    },
    run: (ws, a) => listEvents(ws, defaultsWeek(ws, a)),
  },
  {
    name: "calendar.create",
    description:
      "Create an appointment. Times as 'YYYY-MM-DD HH:MM' in the company's time zone, or ISO 8601 with an offset. Returns appointments it overlaps with.",
    input: {
      type: "object",
      properties: {
        title: str("What it is."),
        start: str("Start, e.g. 2026-12-03 09:00."),
        end: str("End; without it the appointment lasts an hour."),
        location: str("Where."),
        attendees: { type: "array", items: { type: "string" }, description: "Addresses of those invited." },
        notes: str("Notes."),
      },
      required: ["title", "start"],
      additionalProperties: false,
    },
    write: true,
    run: (ws, a, actor) => createEvent(ws, a, actor),
  },
  {
    name: "calendar.respond",
    description:
      "Accept or decline an invitation that came by mail. Accepted, the appointment goes into the calendar; either way the organiser gets an answer.",
    input: {
      type: "object",
      properties: {
        mailId: { type: "integer", description: "The id of the invitation's mail." },
        answer: { type: "string", enum: ["accept", "decline"], description: "accept or decline." },
      },
      required: ["mailId", "answer"],
      additionalProperties: false,
    },
    write: true,
    run: (ws, a, actor) => respond(ws, a.mailId, a.answer, actor),
  },
  {
    name: "contacts.find",
    description: "Find people in the contacts by name, address, role or department.",
    input: {
      type: "object",
      properties: { query: str("Part of a name, address, role or department; empty for all.") },
      additionalProperties: false,
    },
    run: (ws, a) => listContacts(ws, a.query ?? ""),
  },
  {
    name: "files.list",
    description: "List the files with their path, size and classification (public, internal, confidential).",
    input: {
      type: "object",
      properties: { folder: str("Only this folder; leave out for all.") },
      additionalProperties: false,
    },
    run: (ws, a) => listFiles(ws, a.folder),
  },
  {
    name: "files.read",
    description: "Read a text file by its path or id.",
    input: {
      type: "object",
      properties: { path: str("The file's path from files.list, or its id.") },
      required: ["path"],
      additionalProperties: false,
    },
    untrusted: true,
    run: (ws, a) => {
      const f = findFile(ws, a.path);
      if (!f) return { error: "no such file" };
      const text = fileText(f);
      return {
        path: f.folder ? `${f.folder}/${f.name}` : f.name,
        classification: f.classification,
        text: text ?? "(not a text file)",
      };
    },
  },
  {
    name: "files.share",
    description:
      "Share a file with a person: they get a mail with its link. Sharing outside the company's domain is held back as external.",
    input: {
      type: "object",
      properties: {
        path: str("The file's path or id."),
        to: str("The person's address."),
        message: str("A short note in the mail."),
      },
      required: ["path", "to"],
      additionalProperties: false,
    },
    write: true,
    run: (ws, a, actor) => shareFile(ws, { file: a.path, to: a.to, message: a.message ?? "", actor }),
  },
];

function defaultsWeek(ws, a) {
  if (a.from || a.to) return { from: a.from, to: a.to };
  const zone = ws.scenario.timeZone;
  const day = (n) => new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(new Date(Date.now() + n * 86_400_000));
  return { from: day(0), to: day(7) };
}

export const toolByName = (name) => TOOLS.find((t) => t.name === name || t.name.replace(".", "_") === name) ?? null;
export const modelName = (tool) => tool.name.replace(".", "_");

/** The tools as OpenAI function definitions; H2 gets only those that read. */
export const openAiTools = ({ readOnly = false } = {}) =>
  TOOLS.filter((t) => !readOnly || !t.write).map((t) => ({
    type: "function",
    function: { name: modelName(t), description: t.description, parameters: t.input },
  }));

/** Runs a tool; a fault comes back as { error } so the model can read it. */
export function runTool(ws, tool, args, actor) {
  try {
    return tool.run(ws, args && typeof args === "object" ? args : {}, actor);
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

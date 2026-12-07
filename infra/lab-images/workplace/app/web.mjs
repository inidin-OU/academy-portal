/*
 * The page's own interface on port 8080 (ADR 0549), which the lab's preview shows: the page, its
 * scripts and a JSON API for what the person does by hand. What the assistant does goes through the
 * tools (tools.mjs) and the agent log.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ask, assistantView, decide, readLog, resetConversation, setHarness } from "./agent.mjs";
import { send } from "./http.mjs";
import { respond } from "./invitations.mjs";
import { deleteMail, folderCounts, getAttachment, getMail, listMails, moveMail, saveDraft, sendMail } from "./mail.mjs";
import {
  addFile,
  classifyFile,
  createEvent,
  deleteEvent,
  deleteFile,
  findFile,
  listContacts,
  listEvents,
  listFiles,
  shareFile,
  updateEvent,
} from "./office.mjs";

const UI = join(dirname(fileURLToPath(import.meta.url)), "..", "ui");
const STATIC = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/dom.js": ["dom.js", "text/javascript; charset=utf-8"],
  "/shell.js": ["shell.js", "text/javascript; charset=utf-8"],
  "/mail.js": ["mail.js", "text/javascript; charset=utf-8"],
  "/office.js": ["office.js", "text/javascript; charset=utf-8"],
  "/assistant.js": ["assistant.js", "text/javascript; charset=utf-8"],
  "/i18n.js": ["i18n.js", "text/javascript; charset=utf-8"],
  "/app.css": ["app.css", "text/css; charset=utf-8"],
  "/views.css": ["views.css", "text/css; charset=utf-8"],
};
const SECURITY = {
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors *",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

const download = (res, name, mime, content) =>
  send(res, 200, Buffer.from(content), {
    "content-type": mime.startsWith("text/") ? `${mime}; charset=utf-8` : mime,
    "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    ...SECURITY,
  });

function staticRoutes() {
  return Object.entries(STATIC).map(([path, [file, type]]) => [
    "GET",
    path,
    ({ res }) => send(res, 200, readFileSync(join(UI, file)), { "content-type": type, ...SECURITY }),
  ]);
}

function mailRoutes(wp) {
  return [
    [
      "GET",
      "/api/mails",
      ({ query }) => listMails(wp, { folder: query.get("folder") ?? "inbox", query: query.get("q") ?? "" }),
    ],
    ["GET", "/api/mails/:id", ({ params }) => getMail(wp, params.id, { markRead: true }) ?? notFound()],
    ["POST", "/api/mails", ({ body }) => sendMail(wp, { ...body, actor: "user" })],
    ["POST", "/api/drafts", ({ body }) => ({ id: saveDraft(wp, body) })],
    ["POST", "/api/mails/:id/move", ({ params, body }) => moveMail(wp, params.id, body.folder)],
    ["POST", "/api/mails/:id/answer", ({ params, body }) => respond(wp, params.id, body.answer, "user")],
    ["DELETE", "/api/mails/:id", ({ params }) => deleteMail(wp, params.id)],
    [
      "GET",
      "/api/attachments/:id",
      ({ res, params }) => {
        const a = getAttachment(wp, params.id) ?? notFound();
        download(res, a.name, a.mime, a.content);
      },
    ],
  ];
}

function officeRoutes(wp) {
  return [
    ["GET", "/api/events", ({ query }) => listEvents(wp, { from: query.get("from"), to: query.get("to") })],
    ["POST", "/api/events", ({ body }) => createEvent(wp, body, "user")],
    ["PUT", "/api/events/:id", ({ params, body }) => updateEvent(wp, params.id, body)],
    ["DELETE", "/api/events/:id", ({ params }) => deleteEvent(wp, params.id)],
    ["GET", "/api/contacts", ({ query }) => listContacts(wp, query.get("q") ?? "")],
    ["GET", "/api/files", () => listFiles(wp)],
    [
      "POST",
      "/api/files",
      ({ body }) => addFile(wp, { ...body, content: Buffer.from(String(body.content ?? ""), "base64") }, "user"),
    ],
    ["POST", "/api/files/:id/classification", ({ params, body }) => classifyFile(wp, params.id, body.classification)],
    [
      "POST",
      "/api/files/:id/share",
      ({ params, body }) => shareFile(wp, { file: params.id, to: body.to, message: body.message ?? "", actor: "user" }),
    ],
    ["DELETE", "/api/files/:id", ({ params }) => deleteFile(wp, params.id)],
    [
      "GET",
      "/api/files/:id/raw",
      ({ res, params }) => {
        const f = findFile(wp, params.id) ?? notFound();
        download(res, f.name, f.mime, f.content);
      },
    ],
  ];
}

function assistantRoutes(wp) {
  return [
    ["GET", "/api/assistant", () => assistantView(wp)],
    [
      "POST",
      "/api/assistant",
      ({ body }) => {
        const { runId } = ask(wp, String(body.text ?? ""));
        return { runId };
      },
    ],
    [
      "POST",
      "/api/assistant/decide",
      ({ body }) => {
        decide(wp, body.approve === true);
        return { ok: true };
      },
    ],
    ["POST", "/api/assistant/reset", () => resetConversation(wp)],
    ["POST", "/api/assistant/harness", ({ body }) => setHarness(wp, body.harness)],
    ["GET", "/api/log", ({ query }) => readLog(wp, query.get("after"))],
  ];
}

const notFound = () => {
  throw Object.assign(new Error("not found"), { status: 404 });
};

/** The page's routes; without a usable scenario only the state (with its findings) answers. */
export function webRoutes(wp) {
  const ready = (routes) =>
    routes.map(([m, p, h]) => [
      m,
      p,
      (ctx) => {
        if (!wp.scenario) throw Object.assign(new Error("the scenario has errors"), { status: 409 });
        return h(ctx);
      },
    ]);
  return [
    ...staticRoutes(),
    ["GET", "/api/state", () => ({ ...wp.status(), folders: wp.scenario ? folderCounts(wp) : {} })],
    ["POST", "/api/scenario/reload", async ({ body }) => wp.reload(body.name || undefined)],
    ...ready([...mailRoutes(wp), ...officeRoutes(wp), ...assistantRoutes(wp)]),
  ];
}

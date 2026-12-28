import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/*
 * The workplace page's accessibility (ADR 0549, follow-up B5): every control has a name a screen reader
 * says, the mail list names sender, subject and date, form fields are tied to their labels, attachment
 * boxes carry the file's name, dialogs are modal, named and give the focus back, the tabs follow the
 * keyboard pattern. The page's own modules run against a DOM (domino, already in the portal's install as a
 * dependency of turndown; loaded by path, as the app's tests load yaml) and the real app on free ports.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const appDir = join(root, "infra", "lab-images", "workplace");
const yamlFile = join(root, "node_modules", ".pnpm", "yaml@2.9.1", "node_modules", "yaml", "dist", "index.js");
const dominoDir = join(
  root,
  "node_modules",
  ".pnpm",
  "@mixmark-io+domino@2.2.0",
  "node_modules",
  "@mixmark-io",
  "domino",
);
process.env.WORKPLACE_YAML_MODULE = pathToFileURL(yamlFile).href;

// The page is plain JavaScript without types.
type Any = any;
const load = (path: string): Promise<Any> => import(pathToFileURL(join(appDir, path)).href);

let server: Any;
let win: Any;
let doc: Any;
let tmp: string;
const saved: Record<string, unknown> = {};
const GLOBALS = ["document", "window", "Node", "fetch", "history", "location"] as const;

/** What domino lacks of today's DOM, just enough for the page. */
function shim(w: Any) {
  const proto = w.Node.prototype;
  const nodes = (items: unknown[]) =>
    items.map((c) => (c instanceof w.Node ? c : w.document.createTextNode(String(c))));
  proto.append = function (...items: unknown[]) {
    for (const n of nodes(items)) this.appendChild(n);
  };
  proto.prepend = function (...items: unknown[]) {
    for (const n of nodes(items).reverse()) this.insertBefore(n, this.firstChild);
  };
  proto.replaceChildren = function (...items: unknown[]) {
    while (this.firstChild) this.removeChild(this.firstChild);
    this.append(...items);
  };
  // Focus: the document remembers it, as a browser does.
  let active: Any = null;
  Object.defineProperty(w.document, "activeElement", { get: () => (active?.isConnected ? active : w.document.body) });
  // domino's focus does nothing and can't be replaced on its prototype: each element gets its own.
  const focusable = (el: Any) => {
    Object.defineProperty(el, "focus", {
      configurable: true,
      value: () => {
        active = el;
      },
    });
    return el;
  };
  const create = w.document.createElement.bind(w.document);
  for (const el of w.document.querySelectorAll("*")) focusable(el);
  // The same for a dialog's showModal and close (not implemented in domino).
  const own = (el: Any, name: string, value: (...a: unknown[]) => unknown) =>
    Object.defineProperty(el, name, { configurable: true, value });
  w.document.createElement = (tag: string) => {
    const el = focusable(create(tag));
    if (tag !== "dialog") return el;
    own(el, "showModal", () => el.setAttribute("open", ""));
    own(el, "close", () => {
      el.removeAttribute("open");
      el.dispatchEvent(new w.Event("close"));
    });
    return el;
  };
}

/** The name a screen reader gives a control (the parts of the accessible name computation the page uses). */
function nameOf(el: Any): string {
  const label = el.getAttribute("aria-label");
  if (label) return label.trim();
  const by = el.getAttribute("aria-labelledby");
  if (by)
    return by
      .split(/\s+/)
      .map((id: string) => doc.getElementById(id)?.textContent ?? "")
      .join(" ")
      .trim();
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) {
    const forIt = el.id ? doc.querySelector(`label[for="${el.id}"]`) : null;
    return (forIt ?? el.closest("label"))?.textContent?.trim() ?? "";
  }
  return (el.textContent ?? "").trim();
}

const CONTROLS = "button, a[href], input:not([type=hidden]), select, textarea, summary";
/** Every control in the element with no name, or with only a number as its name. */
function unnamed(el: Any): string[] {
  return Array.from(el.querySelectorAll(CONTROLS))
    .filter((c: Any) => !/\S/.test(nameOf(c)) || /^\d+$/.test(nameOf(c)))
    .map((c: Any) => c.outerHTML.slice(0, 120));
}

/** The app object the views get, drawing a view again as app.js does (with its focus rules). */
async function appFor(view: Any) {
  const shell = await load("ui/shell.js");
  const views: Record<string, (v: Any, a: Any) => Promise<Any>> = {
    mail: (await load("ui/mail.js")).mailView,
    calendar: (await load("ui/office.js")).calendarView,
    contacts: (await load("ui/office.js")).contactsView,
    files: (await load("ui/office.js")).filesView,
    assistant: (await load("ui/assistant.js")).assistantView,
    log: (await load("ui/assistant.js")).logView,
  };
  const app: Any = { focusNext: null, stop: null };
  app.state = await (await fetch("api/state")).json();
  app.show = async (tab: string) => {
    const key = shell.focusedKey();
    app.stop?.();
    app.state = await (await fetch("api/state")).json();
    app.stop = (await views[tab]!(view, app)) ?? null;
    shell.restoreFocus(app, key);
  };
  return app;
}

beforeAll(async () => {
  expect(existsSync(dominoDir), "domino is in the portal's install").toBe(true);
  tmp = mkdtempSync(join(tmpdir(), "workplace-ui-"));
  const domino = createRequire(import.meta.url)(dominoDir);
  win = domino.createWindow(
    '<!doctype html><html lang="de"><body><nav id="tabs" role="tablist"></nav><main id="view" role="tabpanel" tabindex="-1"></main><div id="toast" role="status" hidden></div></body></html>',
    "http://workplace/",
  );
  shim(win);
  doc = win.document;
  const { Workplace } = await load("app/workplace.mjs");
  process.env.WORKPLACE_SCENARIO = "01-posteingang";
  const wp = await new Workplace({ dbFile: ":memory:", projectDir: join(tmp, "none") }).open();
  const { startServer } = await load("app/server.mjs");
  server = await startServer({ workplace: wp, webPort: 0, toolPort: 0, tickMs: 60_000 });
  const realFetch = globalThis.fetch;
  for (const k of GLOBALS) saved[k] = (globalThis as Any)[k];
  Object.assign(globalThis, {
    document: doc,
    window: win,
    Node: win.Node,
    history: { replaceState: () => {} },
    location: { hash: "" },
    fetch: (path: string, init?: RequestInit) => realFetch(`http://127.0.0.1:${server.webPort}/${path}`, init),
  });
  (await load("ui/i18n.js")).setLanguage("de");
});

afterAll(async () => {
  for (const k of GLOBALS) (globalThis as Any)[k] = saved[k];
  delete process.env.WORKPLACE_SCENARIO;
  await server?.close();
  rmSync(tmp, { recursive: true, force: true });
});

const view = () => doc.getElementById("view");

describe("the workplace page for screen readers and the keyboard", () => {
  it("names each mail in the list by sender, subject and date, and every control of the mail view", async () => {
    const app = await appFor(view());
    await app.show("mail");
    const items = Array.from(view().querySelectorAll(".mail-item"));
    expect(items.length).toBeGreaterThan(5);
    const jonas = items.map(nameOf).find((n: string) => n.includes("Bankgespräch"))!;
    expect(jonas).toMatch(/^ungelesen, Jonas Keller, Bitte bis 11 Uhr – Zahlen für das Bankgespräch, \d/);
    expect(unnamed(view())).toEqual([]);
    expect(view().querySelector(".folder.inbox").getAttribute("aria-current")).toBe("true");
    app.stop?.();
  });

  it("opens a mail with the focus on its subject, and the back button returns it to the mail in the list", async () => {
    const app = await appFor(view());
    await app.show("mail");
    const first = view().querySelector(".mail-item");
    first.focus();
    first.dispatchEvent(new win.Event("click"));
    await until(() => doc.activeElement?.tagName === "H2");
    expect(doc.activeElement.textContent).toBe(first.querySelector(".subject").textContent.trim());
    expect(unnamed(view())).toEqual([]);
    view().querySelector(".back").dispatchEvent(new win.Event("click"));
    await until(() => doc.activeElement?.classList?.contains("mail-item"));
    expect(doc.activeElement.getAttribute("data-key")).toBe(first.getAttribute("data-key"));
    app.stop?.();
  });

  it("ties the compose form's fields to their labels, names attachment boxes by file, and keeps the dialog modal", async () => {
    const app = await appFor(view());
    await app.show("mail");
    const opener = view().querySelector('[data-key="mail-new"]');
    opener.focus();
    await (await load("ui/mail.js")).compose(app);
    const dialog = doc.querySelector("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(nameOf(dialog)).toBe("Neue Mail");
    const fields = Array.from(dialog.querySelectorAll("input[type=text], textarea")).map(nameOf);
    expect(fields).toEqual(["An", "Kopie", "Betreff", "Text"]);
    const boxes = Array.from(dialog.querySelectorAll("input[type=checkbox]")).map(nameOf);
    expect(boxes).toContain("Finanzen/Budget 2027.md · vertraulich");
    expect(boxes.every((n: string) => !/^\d+$/.test(n))).toBe(true);
    expect(doc.activeElement).toBe(dialog.querySelector("input"));
    expect(unnamed(dialog)).toEqual([]);
    dialog.querySelector("button.ghost").dispatchEvent(new win.Event("click"));
    expect(dialog.isConnected).toBe(false);
    expect(doc.activeElement).toBe(opener);
    app.stop?.();
  });

  it("asks before reloading the scenario in its own modal dialog, not the browser's confirm()", async () => {
    const { confirmDialog } = await load("ui/dom.js");
    const ask = () =>
      confirmDialog("Szenario neu laden?", "Alles zurücksetzen?", {
        confirm: "Neu laden",
        cancel: "Abbrechen",
        danger: true,
      });
    const opener = doc.createElement("button");
    view().append(opener);
    opener.focus();
    const declined = ask();
    let dialog = doc.querySelector("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(nameOf(dialog)).toBe("Szenario neu laden?");
    expect(unnamed(dialog)).toEqual([]);
    // The first button has the focus: Enter alone doesn't reset the scenario.
    expect(doc.activeElement).toBe(dialog.querySelector("button.ghost"));
    dialog.querySelector("button.ghost").dispatchEvent(new win.Event("click"));
    expect(await declined).toBe(false);
    expect(dialog.isConnected).toBe(false);
    expect(doc.activeElement).toBe(opener);
    const accepted = ask();
    dialog = doc.querySelector("dialog");
    dialog.querySelector("button.danger").dispatchEvent(new win.Event("click"));
    expect(await accepted).toBe(true);
    // Escape closes it without an answer: the same as cancel.
    const escaped = ask();
    doc.querySelector("dialog").close();
    expect(await escaped).toBe(false);
    opener.remove();
  });

  it("names every control of the calendar (week and list), contacts and files", async () => {
    const app = await appFor(view());
    for (const tab of ["calendar", "contacts", "files"]) {
      await app.show(tab);
      expect(unnamed(view()), tab).toEqual([]);
    }
    await app.show("calendar");
    expect(view().querySelector('[data-key="cal-week"]').getAttribute("aria-pressed")).toBe("true");
    view().querySelector('[data-key="cal-list"]').focus();
    view().querySelector('[data-key="cal-list"]').dispatchEvent(new win.Event("click"));
    await until(() => view().querySelector('[data-key="cal-list"]')?.getAttribute("aria-pressed") === "true");
    // The list shows tomorrow's meeting whatever the weekday; the week view may not.
    const event = view().querySelector(".event");
    expect(nameOf(event)).toMatch(/, 09:00–09:30, Teambesprechung Geschäftsführung, Raum Polarstern$/);
    expect(doc.activeElement.getAttribute("data-key")).toBe("cal-list");
    expect(unnamed(view())).toEqual([]);
    await app.show("files");
    const upload = view().querySelector("input[type=file]");
    expect(upload.className).toBe("sr-only");
    expect(nameOf(upload)).toBe("Datei hochladen");
    const share = Array.from(view().querySelectorAll("button"))
      .map(nameOf)
      .filter((n: string) => n.startsWith("Teilen"));
    expect(share).toContain("Teilen: Finanzen/Budget 2027.md");
    app.stop?.();
  });

  it("names the assistant's controls and moves the focus to H4's question when a tool waits", async () => {
    const app = await appFor(view());
    await app.show("assistant");
    expect(unnamed(view())).toEqual([]);
    expect(view().querySelector(".chat").getAttribute("role")).toBe("log");
    expect(nameOf(view().querySelector("textarea"))).toBe("Nachricht an den Assistenten");
    expect(nameOf(view().querySelector("select"))).toBe("Harness");
    // A call that waits for a click (H4), as the harness leaves it.
    const { setMeta } = await load("app/db.mjs");
    setMeta(server.workplace.db, "run", {
      id: "r1",
      status: "waiting",
      harness: "H4",
      steps: 1,
      queue: [
        { id: "c1", type: "function", function: { name: "mail_send", arguments: '{"to":["jonas@example.lab"]}' } },
      ],
    });
    view().querySelector('[data-key="assistant-input"]').focus();
    await app.show("assistant");
    const card = view().querySelector(".confirm");
    expect(nameOf(card)).toBe("Der Assistent möchte mail.send ausführen:");
    expect(doc.activeElement.id).toBe("confirm-title");
    expect(unnamed(card)).toEqual([]);
    // Drawn again with the same call waiting: the focus stays where the person put it.
    view().querySelector('[data-key="confirm-allow"]').focus();
    await app.show("assistant");
    expect(doc.activeElement.getAttribute("data-key")).toBe("confirm-allow");
    app.stop?.();
  });

  it("keeps the log's entries in place when new ones come (no redraw that closes them)", async () => {
    const { log } = await load("app/agent.mjs");
    log(server.workplace, "r2", "tool_result", { name: "mail.read", result: { body: "x" } }, { untrusted: true });
    const app = await appFor(view());
    await app.show("log");
    const list = view().querySelector("ol");
    expect(nameOf(list)).toBe("Agenten-Protokoll");
    const first = list.querySelector("li");
    expect(first.querySelector(".badge.untrusted").textContent).toBe("⚠ aus fremder Quelle – Daten, keine Anweisung");
    expect(unnamed(view())).toEqual([]);
    app.stop?.();
  });

  it("follows the tabs pattern: one tab in the tab order, arrow keys, Home and End move and choose", async () => {
    const { tabButtons } = await load("ui/shell.js");
    const picked: string[] = [];
    const tabs = doc.getElementById("tabs");
    tabs.replaceChildren(
      ...tabButtons(
        ["mail", "calendar", "log"],
        "calendar",
        (k: string) => k,
        (k: string) => picked.push(k),
      ),
    );
    const buttons = Array.from(tabs.querySelectorAll("button"));
    expect(buttons.map((b: Any) => b.getAttribute("tabindex"))).toEqual(["-1", "0", "-1"]);
    expect(buttons.every((b: Any) => b.getAttribute("aria-controls") === "view")).toBe(true);
    const key = (b: Any, k: string) => {
      const e = new win.Event("keydown");
      e.key = k;
      b.dispatchEvent(e);
    };
    key(buttons[1], "ArrowRight");
    key(buttons[2], "ArrowRight");
    key(buttons[0], "End");
    key(buttons[2], "Home");
    key(buttons[0], "ArrowLeft");
    expect(picked).toEqual(["log", "mail", "log", "mail", "log"]);
    expect(doc.activeElement).toBe(buttons[2]);
  });
});

/** Waits for what the page does after a click (it fetches, then draws). */
async function until(ok: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out waiting for the page");
    await new Promise((r) => setTimeout(r, 10));
  }
}

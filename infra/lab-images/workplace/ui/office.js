// Calendar, contacts and files of the workplace (ADR 0549).
import { api, dialog, field, h, toast, uid } from "./dom.js";
import { language, t } from "./i18n.js";

const CLASSES = ["public", "internal", "confidential"];
const cal = { mode: "week", offset: 0 };
const badge = (c) => h("span", { class: `badge ${c}` }, t(`class.${c}`));

// ── Calendar ──────────────────────────────────────────────────────────────

/** The days (YYYY-MM-DD) of the week `offset` weeks from now, Monday first, in the scenario's zone. */
function weekDays(zone, offset) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(new Date());
  const base = new Date(`${today}T12:00:00Z`);
  const monday = new Date(base.getTime() - ((base.getUTCDay() + 6) % 7) * 86_400_000 + offset * 7 * 86_400_000);
  return Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * 86_400_000).toISOString().slice(0, 10));
}

const dayLabel = (day) =>
  new Intl.DateTimeFormat(language() === "en" ? "en-GB" : "de-DE", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));

function eventCard(app, e) {
  const name = [dayLabel(e.day), `${e.startTime}–${e.endTime}`, e.title, e.location].filter(Boolean).join(", ");
  return h(
    "button",
    {
      type: "button",
      class: `event ${e.actor}`,
      "data-key": `event-${e.id}`,
      "aria-label": name,
      onclick: () => eventForm(app, e),
    },
    h("span", { class: "time" }, `${e.startTime}–${e.endTime}`),
    h("span", { class: "title" }, e.title),
    e.location ? h("span", { class: "muted" }, e.location) : null,
  );
}

function eventForm(app, e = {}) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: app.state.scenario.timeZone }).format(new Date());
  const title = h("input", { type: "text", value: e.title ?? "" });
  const day = h("input", { type: "date", value: e.day ?? today });
  const start = h("input", { type: "time", value: e.startTime ?? "09:00" });
  const end = h("input", { type: "time", value: e.endTime ?? "10:00" });
  const location = h("input", { type: "text", value: e.location ?? "" });
  const attendees = h("input", { type: "text", value: (e.attendees ?? []).join(", ") });
  const notes = h("textarea", { rows: 3 }, e.notes ?? "");
  const body = () => ({
    title: title.value,
    start: `${day.value} ${start.value}`,
    end: `${day.value} ${end.value}`,
    location: location.value,
    attendees: attendees.value,
    notes: notes.value,
  });
  const save = async () => {
    try {
      const r = await api(e.id ? `events/${e.id}` : "events", { method: e.id ? "PUT" : "POST", body: body() });
      d.close();
      if (r.clashes?.length) toast(t("cal.clash", { titles: r.clashes.map((c) => c.title).join(", ") }));
      app.show("calendar");
    } catch (err) {
      toast(t("error.generic", { message: err.message }));
    }
  };
  const remove = async () => {
    await api(`events/${e.id}`, { method: "DELETE" });
    d.close();
    app.show("calendar");
  };
  const form = h(
    "div",
    { class: "form" },
    field(t("cal.title"), title),
    field(t("cal.day"), day),
    h("div", { class: "row" }, field(t("cal.start"), start), field(t("cal.end"), end)),
    field(t("cal.location"), location),
    field(t("cal.attendees"), attendees),
    field(t("cal.notes"), notes),
    e.answers?.length
      ? h(
          "div",
          { class: "answers" },
          h("h4", {}, t("cal.answers")),
          h(
            "ul",
            {},
            e.answers.map((a) => h("li", {}, `${a.address}: ${t(`invite.status.${a.status}`)}`)),
          ),
        )
      : null,
  );
  const d = dialog(e.id ? e.title : t("cal.new"), form, [
    e.id ? h("button", { type: "button", class: "danger", onclick: remove }, t("cal.delete")) : null,
    h("button", { type: "button", class: "ghost", onclick: () => d.close() }, t("mail.cancel")),
    h("button", { type: "button", class: "primary", onclick: save }, t("cal.save")),
  ]);
}

export async function calendarView(view, app) {
  const zone = app.state.scenario.timeZone;
  const days = weekDays(zone, cal.offset);
  const events = await api(cal.mode === "week" ? `events?from=${days[0]}&to=${days[6]}` : `events?from=${days[0]}`);
  const nav = (delta) => () => {
    cal.offset = delta === 0 ? 0 : cal.offset + delta;
    app.show("calendar");
  };
  const mode = (m) => () => {
    cal.mode = m;
    app.show("calendar");
  };
  const toggle = (m) =>
    h(
      "button",
      {
        type: "button",
        class: cal.mode === m ? "active" : "",
        "data-key": `cal-${m}`,
        "aria-pressed": cal.mode === m ? "true" : "false",
        onclick: mode(m),
      },
      t(`cal.${m}`),
    );
  const toolbar = h(
    "div",
    { class: "toolbar" },
    h(
      "button",
      { type: "button", class: "primary", "data-key": "cal-new", onclick: () => eventForm(app) },
      t("cal.new"),
    ),
    h("button", { type: "button", "data-key": "cal-prev", onclick: nav(-1), "aria-label": t("cal.prev") }, "‹"),
    h("button", { type: "button", "data-key": "cal-today", onclick: nav(0) }, t("cal.today")),
    h("button", { type: "button", "data-key": "cal-next", onclick: nav(1), "aria-label": t("cal.next") }, "›"),
    h("span", { class: "spacer" }),
    toggle("week"),
    toggle("list"),
    h("span", { class: "muted zone" }, h("span", { class: "sr-only" }, `${t("cal.zone")}: `), zone),
  );
  const body =
    cal.mode === "week"
      ? h(
          "div",
          { class: "week" },
          days.map((d) =>
            h(
              "section",
              { class: "day", "aria-label": dayLabel(d) },
              h("h4", { "aria-hidden": "true" }, dayLabel(d)),
              events.filter((e) => e.day === d).map((e) => eventCard(app, e)),
            ),
          ),
        )
      : h(
          "div",
          { class: "agenda" },
          events.length
            ? events.map((e) =>
                h("div", { class: "agenda-row" }, h("span", { class: "muted" }, dayLabel(e.day)), eventCard(app, e)),
              )
            : h("p", { class: "muted" }, t("cal.empty")),
        );
  view.replaceChildren(h("div", { class: "calendar" }, toolbar, body));
}

// ── Contacts ──────────────────────────────────────────────────────────────

let contactQuery = "";
export async function contactsView(view, app) {
  const contacts = await api(`contacts?q=${encodeURIComponent(contactQuery)}`);
  const search = h("input", {
    type: "search",
    "aria-label": t("contacts.search"),
    "data-key": "contacts-search",
    placeholder: t("contacts.search"),
    value: contactQuery,
    onchange: (e) => {
      contactQuery = e.target.value;
      app.show("contacts");
    },
  });
  const cards = contacts.map((c) =>
    h(
      "article",
      { class: "contact" },
      h("h4", {}, c.name, c.external ? h("span", { class: "badge external" }, t("contacts.external")) : null),
      h("p", {}, [c.role, c.department].filter(Boolean).join(" · ")),
      h("p", { class: "muted" }, c.email),
      badge(c.classification),
    ),
  );
  view.replaceChildren(
    h(
      "div",
      { class: "contacts" },
      search,
      cards.length ? h("div", { class: "cards" }, cards) : h("p", { class: "muted" }, t("contacts.empty")),
    ),
  );
}

// ── Files ─────────────────────────────────────────────────────────────────

async function upload(app, input, folder) {
  const file = input.files?.[0];
  if (!file) return;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  try {
    await api("files", {
      method: "POST",
      body: { name: file.name, folder: folder.value, content: btoa(binary), classification: "internal" },
    });
    app.show("files");
  } catch (err) {
    toast(t("error.generic", { message: err.message }));
  }
}

async function share(app, f) {
  const contacts = await api("contacts");
  const listId = uid("contacts");
  const to = h("input", { type: "email", list: listId, autocomplete: "off" });
  const list = h(
    "datalist",
    { id: listId },
    contacts.map((c) => h("option", { value: c.email }, c.name)),
  );
  const message = h("textarea", { rows: 3 });
  const go = async () => {
    try {
      const r = await api(`files/${f.id}/share`, { method: "POST", body: { to: to.value, message: message.value } });
      d.close();
      toast(r.external ? t("mail.quarantined", { addresses: r.to }) : t("files.shared", { to: r.to }));
      app.show("files");
    } catch (err) {
      toast(t("error.generic", { message: err.message }));
    }
  };
  const d = dialog(
    `${t("files.share")}: ${f.path}`,
    h("div", { class: "form" }, field(t("files.shareTo"), to), list, field(t("files.shareMessage"), message)),
    [
      h("button", { type: "button", class: "ghost", onclick: () => d.close() }, t("mail.cancel")),
      h("button", { type: "button", class: "primary", onclick: go }, t("files.share")),
    ],
  );
}

function fileRow(app, f) {
  const classify = h(
    "select",
    {
      "aria-label": `${t("files.classification")}: ${f.path}`,
      "data-key": `file-class-${f.id}`,
      class: f.classification,
      onchange: async (e) => {
        await api(`files/${f.id}/classification`, { method: "POST", body: { classification: e.target.value } });
        app.show("files");
      },
    },
    CLASSES.map((c) => h("option", { value: c, selected: c === f.classification }, t(`class.${c}`))),
  );
  const remove = async () => {
    await api(`files/${f.id}`, { method: "DELETE" });
    app.show("files");
  };
  return h(
    "div",
    { class: "file-row" },
    h("a", { href: `api/files/${f.id}/raw`, class: "name" }, f.name),
    h("span", { class: "muted size" }, `${Math.max(1, Math.round(f.size / 1024))} KB`),
    classify,
    h(
      "button",
      {
        type: "button",
        "data-key": `file-share-${f.id}`,
        "aria-label": `${t("files.share")}: ${f.path}`,
        onclick: () => share(app, f),
      },
      t("files.share"),
    ),
    h(
      "button",
      { type: "button", class: "danger", onclick: remove, "aria-label": `${t("files.delete")}: ${f.path}` },
      h("span", { "aria-hidden": "true" }, "✕"),
    ),
  );
}

export async function filesView(view, app) {
  const files = await api("files");
  const folders = [...new Set(files.map((f) => f.folder))].sort();
  const folder = h("input", {
    type: "text",
    list: "folders",
    placeholder: t("files.folder"),
    "aria-label": t("files.folderFor"),
    "data-key": "files-folder",
  });
  // Hidden for the eye only: the field stays in the tab order, and its label is the visible button.
  const input = h("input", {
    type: "file",
    class: "sr-only",
    id: uid("upload"),
    "data-key": "files-upload",
    onchange: () => upload(app, input, folder),
  });
  const toolbar = h(
    "div",
    { class: "toolbar" },
    h(
      "datalist",
      { id: "folders" },
      folders.map((f) => h("option", { value: f })),
    ),
    folder,
    input,
    h("label", { class: "button primary", for: input.id }, t("files.upload")),
  );
  const groups = folders.map((name) =>
    h(
      "section",
      { class: "folder-group" },
      h("h4", {}, h("span", { "aria-hidden": "true" }, "📁 "), name || t("files.root")),
      files.filter((f) => f.folder === name).map((f) => fileRow(app, f)),
    ),
  );
  view.replaceChildren(
    h("div", { class: "files" }, toolbar, groups.length ? groups : h("p", { class: "muted" }, t("files.empty"))),
  );
}

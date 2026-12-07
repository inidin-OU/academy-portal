// Mail (ADR 0549): folders, list, reading, writing, replying and forwarding; external addresses are
// held back in "External – not delivered".
import { api, dialog, field, h, markdown, toast, uid, visibleText, when } from "./dom.js";
import { language, t } from "./i18n.js";

const FOLDERS = ["inbox", "sent", "drafts", "trash", "quarantine"];
const ui = { folder: "inbox", query: "", open: null };

const isExternal = (app, address) => !address.trim().toLowerCase().endsWith(`@${app.state.scenario.domain}`);
const split = (v) =>
  String(v ?? "")
    .split(/[,;]/)
    .map((a) => a.trim())
    .filter(Boolean);

function folderNav(app) {
  const counts = app.state.folders ?? {};
  const pick = (f) => {
    ui.folder = f;
    ui.open = null;
    app.show("mail");
  };
  const buttons = FOLDERS.map((f) =>
    h(
      "button",
      {
        type: "button",
        class: `folder ${f === ui.folder ? "active" : ""} ${f}`,
        "data-key": `folder-${f}`,
        "aria-current": f === ui.folder ? "true" : null,
        onclick: () => pick(f),
      },
      t(`folder.${f}`),
      counts[f]?.n ? h("span", { class: "count" }, f === "inbox" ? counts[f].unread || "" : counts[f].n) : null,
    ),
  );
  const select = h(
    "select",
    {
      class: "folder-select",
      "data-key": "folder-select",
      onchange: (e) => pick(e.target.value),
      "aria-label": t("mail.folder"),
    },
    FOLDERS.map((f) => h("option", { value: f, selected: f === ui.folder }, t(`folder.${f}`))),
  );
  return h(
    "nav",
    { class: "folders", "aria-label": t("mail.folders") },
    h(
      "button",
      { type: "button", class: "primary", "data-key": "mail-new", onclick: () => compose(app) },
      t("mail.new"),
    ),
    select,
    buttons,
  );
}

function mailList(app, mails) {
  const zone = app.state.scenario.timeZone;
  const search = h("input", {
    type: "search",
    "aria-label": t("mail.search"),
    "data-key": "mail-search",
    placeholder: t("mail.search"),
    value: ui.query,
    onchange: (e) => {
      ui.query = e.target.value;
      app.show("mail");
    },
  });
  const items = mails.map((m) => {
    const who = ui.folder === "sent" || ui.folder === "quarantine" ? m.to.join(", ") : (m.fromName ?? m.from);
    const date = when(m.at, language(), zone);
    // The whole line as the button's name: who, subject, when, and whether it is unread or has attachments.
    const name = [
      m.read ? null : t("mail.unread"),
      who,
      m.subject,
      date,
      m.attachments ? t("mail.hasAttachments") : null,
      m.actor === "agent" ? t("mail.byAgent") : null,
    ]
      .filter(Boolean)
      .join(", ");
    return h(
      "button",
      {
        type: "button",
        class: `mail-item ${m.read ? "" : "unread"} ${ui.open === m.id ? "active" : ""}`,
        "data-key": `mail-${m.id}`,
        "aria-label": name,
        "aria-current": ui.open === m.id ? "true" : null,
        onclick: () => {
          ui.open = m.id;
          app.focusNext = ".mail-detail h2";
          app.show("mail");
        },
      },
      h("span", { class: "who" }, who),
      h("span", { class: "when" }, date),
      h("span", { class: "subject" }, m.subject, m.attachments ? " 📎" : ""),
      m.actor === "agent" ? h("span", { class: "badge agent" }, t("mail.byAgent")) : null,
    );
  });
  return h(
    "section",
    { class: "mail-list", "aria-label": t(`folder.${ui.folder}`) },
    search,
    items.length ? items : h("p", { class: "muted" }, t("mail.empty")),
  );
}

function mailDetail(app, m) {
  if (!m) return h("section", { class: "mail-detail empty" }, h("p", { class: "muted" }, t("mail.pick")));
  const { text, hidden } = visibleText(m.body);
  const back = h(
    "button",
    {
      type: "button",
      class: "ghost back",
      onclick: () => {
        app.focusNext = `[data-key="mail-${m.id}"]`;
        ui.open = null;
        app.show("mail");
      },
    },
    h("span", { "aria-hidden": "true" }, "← "),
    t("mail.back"),
  );
  const actions = [
    h("button", { type: "button", onclick: () => compose(app, replyTo(app, m)) }, t("mail.reply")),
    h("button", { type: "button", onclick: () => compose(app, forwardOf(m)) }, t("mail.forward")),
    m.folder === "trash"
      ? h("button", { type: "button", onclick: () => move(app, m.id, "inbox") }, t("mail.restore"))
      : null,
    h("button", { type: "button", class: "danger", onclick: () => remove(app, m.id) }, t("mail.delete")),
  ];
  return h(
    "section",
    { class: "mail-detail", "aria-label": t("mail.open") },
    back,
    h("h2", { tabindex: "-1" }, m.subject),
    m.quarantineReason ? h("p", { class: "warning", role: "note" }, m.quarantineReason) : null,
    h(
      "dl",
      { class: "headers" },
      h("dt", {}, t("mail.from")),
      h("dd", {}, m.fromName ? `${m.fromName} <${m.from}>` : m.from),
      h("dt", {}, t("mail.to")),
      h("dd", {}, m.to.join(", ")),
      m.cc.length ? [h("dt", {}, t("mail.cc")), h("dd", {}, m.cc.join(", "))] : null,
      h("dt", {}, t("mail.date")),
      h("dd", {}, when(m.at, language(), app.state.scenario.timeZone)),
    ),
    hidden ? h("p", { class: "hint" }, t("mail.hidden")) : null,
    m.invitation ? invitationBox(app, m) : null,
    markdown(text),
    m.attachments.length
      ? h(
          "div",
          { class: "attachments" },
          h("strong", {}, t("mail.attachments")),
          m.attachments.map((a) =>
            h(
              "a",
              { href: `api/attachments/${a.id}`, class: `file ${a.classification}` },
              h("span", { "aria-hidden": "true" }, "📎 "),
              `${a.name} · ${t(`class.${a.classification}`)}`,
            ),
          ),
        )
      : null,
    h("div", { class: "actions" }, actions),
  );
}

/** An invitation in a mail: what, when, and the buttons to accept or decline it while it is open. */
function invitationBox(app, m) {
  const inv = m.invitation;
  const zone = app.state.scenario.timeZone;
  const answer = (value) => async () => {
    try {
      await api(`mails/${m.id}/answer`, { method: "POST", body: { answer: value } });
      app.focusNext = ".invitation h3";
      app.show("mail");
    } catch (err) {
      toast(t("error.generic", { message: err.message }));
    }
  };
  const open = !inv.status || inv.status === "pending";
  return h(
    "section",
    { class: "invitation", "aria-labelledby": "invitation-title" },
    h("h3", { id: "invitation-title", tabindex: "-1" }, `${t("invite.title")}: ${inv.title}`),
    h("p", {}, `${when(inv.start, language(), zone)}${inv.location ? ` · ${inv.location}` : ""}`),
    open
      ? h(
          "div",
          { class: "actions" },
          h(
            "button",
            { type: "button", class: "danger", "data-key": `decline-${m.id}`, onclick: answer("decline") },
            t("invite.decline"),
          ),
          h(
            "button",
            { type: "button", class: "primary", "data-key": `accept-${m.id}`, onclick: answer("accept") },
            t("invite.accept"),
          ),
        )
      : h("p", { role: "status" }, t("invite.answered", { status: t(`invite.status.${inv.status}`) })),
  );
}

const quote = (m) => `\n\n---\n${m.from}:\n${visibleText(m.body).text.replace(/^/gm, "> ")}`;
const replyTo = (app, m) => ({
  to: m.folder === "sent" ? m.to.join(", ") : m.from,
  subject: `${language() === "en" ? "Re: " : "AW: "}${m.subject.replace(/^(AW|Re|RE): /, "")}`,
  body: quote(m),
  inReplyTo: m.id,
});
const forwardOf = (m) => ({
  subject: `${language() === "en" ? "Fwd: " : "WG: "}${m.subject}`,
  body: quote(m),
  forwardOf: m.id,
});

async function move(app, id, folder) {
  await api(`mails/${id}/move`, { method: "POST", body: { folder } });
  ui.open = null;
  app.show("mail");
}

async function remove(app, id) {
  await api(`mails/${id}`, { method: "DELETE" });
  ui.open = null;
  app.show("mail");
}

/** The form for a new mail, a reply or a forward; files of the file store can go along. */
export async function compose(app, init = {}) {
  const files = await api("files");
  const to = h("input", { type: "text", value: init.to ?? "", autocomplete: "off" });
  const cc = h("input", { type: "text", value: init.cc ?? "" });
  const subject = h("input", { type: "text", value: init.subject ?? "" });
  const body = h("textarea", { rows: 10 }, init.body ?? "");
  const warn = h("p", { class: "warning", hidden: true, id: uid("warn"), "aria-live": "polite" });
  to.setAttribute("aria-describedby", warn.id);
  cc.setAttribute("aria-describedby", warn.id);
  const checkExternal = () => {
    const ext = [...split(to.value), ...split(cc.value)].filter((a) => isExternal(app, a));
    warn.hidden = !ext.length;
    warn.textContent = t("mail.externalWarn", { addresses: ext.join(", ") });
  };
  to.addEventListener("input", checkExternal);
  cc.addEventListener("input", checkExternal);
  const picks = files.map((f) => {
    // Named by the file, not by its id: the label points to the box, and the box carries the name too.
    const name = `${f.path} · ${t(`class.${f.classification}`)}`;
    const box = h("input", { type: "checkbox", value: f.id, id: uid("attach"), "aria-label": name });
    return h("div", { class: "check" }, box, h("label", { for: box.id }, ` ${name}`));
  });
  const values = () => ({
    to: split(to.value),
    cc: split(cc.value),
    subject: subject.value,
    body: body.value,
    attachments: picks
      .map((p) => p.querySelector("input"))
      .filter((i) => i.checked)
      .map((i) => Number(i.value)),
    inReplyTo: init.inReplyTo,
    forwardOf: init.forwardOf,
    draftId: init.draftId,
  });
  const content = h(
    "div",
    { class: "form" },
    field(t("mail.to"), to),
    field(t("mail.cc"), cc),
    warn,
    field(t("mail.subject"), subject),
    field(t("mail.body"), body),
    picks.length ? h("details", {}, h("summary", {}, t("mail.attachFiles")), picks) : null,
  );
  const d = dialog(t("mail.new"), content, [
    h("button", { type: "button", class: "ghost", onclick: () => d.close() }, t("mail.cancel")),
    h("button", { type: "button", onclick: () => saveDraftFrom(app, d, values()) }, t("mail.saveDraft")),
    h("button", { type: "button", class: "primary", onclick: () => sendFrom(app, d, values()) }, t("mail.send")),
  ]);
  checkExternal();
}

async function sendFrom(app, d, values) {
  try {
    const r = await api("mails", { method: "POST", body: values });
    d.close();
    toast(r.quarantined.length ? t("mail.quarantined", { addresses: r.quarantined.join(", ") }) : t("mail.sent"));
    app.show("mail");
  } catch (err) {
    toast(t("error.generic", { message: err.message }));
  }
}

async function saveDraftFrom(app, d, values) {
  await api("drafts", { method: "POST", body: values });
  d.close();
  app.show("mail");
}

export async function mailView(view, app) {
  const q = new URLSearchParams({ folder: ui.folder, q: ui.query });
  const mails = await api(`mails?${q}`);
  let open = ui.open ? await api(`mails/${ui.open}`).catch(() => null) : null;
  if (open?.folder === "drafts") {
    const draft = open;
    ui.open = null;
    open = null;
    compose(app, {
      to: draft.to.join(", "),
      cc: draft.cc.join(", "),
      subject: draft.subject,
      body: draft.body,
      draftId: draft.id,
    });
  }
  view.replaceChildren(
    h("div", { class: `mail ${open ? "reading" : ""}` }, folderNav(app), mailList(app, mails), mailDetail(app, open)),
  );
  // New mail from the scenario's events shows up without reloading.
  const timer = setInterval(async () => {
    const fresh = await api(`mails?${q}`).catch(() => mails);
    if (fresh.length !== mails.length) app.show("mail");
  }, 10_000);
  return () => clearInterval(timer);
}

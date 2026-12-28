// The workplace page (ADR 0549): tabs for mail, calendar, contacts, files, the assistant and its log.
import { api, confirmDialog, h, toast } from "./dom.js";
import { setLanguage, t } from "./i18n.js";
import { mailView } from "./mail.js";
import { calendarView, contactsView, filesView } from "./office.js";
import { assistantView, logView } from "./assistant.js";
import { focusedKey, restoreFocus, tabButtons } from "./shell.js";

const TABS = [
  ["mail", mailView],
  ["calendar", calendarView],
  ["contacts", contactsView],
  ["files", filesView],
  ["assistant", assistantView],
  ["log", logView],
];

export const app = { state: null, tab: "mail", stop: null };

export async function refreshState() {
  app.state = await api("state");
  return app.state;
}

function renderHeader() {
  const s = app.state;
  document.getElementById("company").textContent = s.scenario?.company ?? "";
  document.getElementById("me").textContent = s.scenario ? `${s.scenario.me.name} · ${s.scenario.me.email}` : "";
  document.getElementById("scenario-label").textContent = t("scenario.label");
  document.getElementById("skip").textContent = t("skip.toContent");
  const select = document.getElementById("scenario-select");
  select.replaceChildren(
    ...s.scenarios.map((x) => h("option", { value: x.name, selected: x.name === s.scenario?.name }, x.title)),
  );
  const reload = document.getElementById("scenario-reload");
  reload.textContent = t("scenario.reload");
  reload.onclick = () => reloadScenario(select.value);
  select.onchange = () => reloadScenario(select.value);
  document.title = s.scenario?.title ?? "Arbeitsplatz";
}

function renderBanner() {
  const s = app.state;
  const el = document.getElementById("banner");
  const list = (title, items) => [
    h("strong", {}, title),
    h(
      "ul",
      {},
      items.map((e) => h("li", {}, `${e.file.split(/[\\/]/).pop()}:${e.line} ${e.message}`)),
    ),
  ];
  const content = [
    ...(s.errors.length ? list(t("scenario.errors"), s.errors) : []),
    ...(s.warnings.length ? list(t("scenario.warnings"), s.warnings) : []),
  ];
  el.replaceChildren(...content);
  el.hidden = !content.length;
  el.classList.toggle("error", !!s.errors.length);
  el.setAttribute("role", s.errors.length ? "alert" : "status");
}

async function reloadScenario(name) {
  const sure = await confirmDialog(t("scenario.reloadTitle"), t("scenario.reloadConfirm"), {
    confirm: t("scenario.reload"),
    cancel: t("mail.cancel"),
    danger: true,
  });
  if (!sure) {
    renderHeader();
    return;
  }
  try {
    const r = await api("scenario/reload", { method: "POST", body: { name } });
    if (!r.ok) toast(r.errors.map((e) => e.message).join(" · "));
  } catch (err) {
    toast(t("error.generic", { message: err.message }));
  }
  await start();
}

function renderTabs() {
  const label = (key) => [
    t(`tab.${key}`),
    key === "mail" && app.state.folders?.inbox?.unread
      ? h("span", { class: "count" }, app.state.folders.inbox.unread)
      : null,
  ];
  const nav = document.getElementById("tabs");
  nav.setAttribute("aria-label", t("tabs.label"));
  nav.replaceChildren(
    ...tabButtons(
      TABS.map(([key]) => key),
      app.tab,
      label,
      (key) => show(key),
    ),
  );
  document.getElementById("view").setAttribute("aria-labelledby", `tab-${app.tab}`);
}

export async function show(tab = app.tab) {
  const key = focusedKey();
  app.stop?.();
  app.stop = null;
  app.tab = tab;
  history.replaceState(null, "", `#${tab}`);
  await refreshState().catch(() => null);
  renderTabs();
  const view = document.getElementById("view");
  if (!app.state.scenario) {
    view.replaceChildren();
    return;
  }
  const render = TABS.find(([k]) => k === tab)?.[1] ?? mailView;
  try {
    app.stop = (await render(view, app)) ?? null;
  } catch (err) {
    view.replaceChildren(h("p", { class: "error", role: "alert" }, t("error.generic", { message: err.message })));
  }
  restoreFocus(app, key);
}

app.show = show;
app.refreshState = refreshState;

async function start() {
  await refreshState();
  setLanguage(app.state.scenario?.language ?? "de");
  renderHeader();
  renderBanner();
  const wanted = location.hash.slice(1);
  await show(TABS.some(([k]) => k === wanted) ? wanted : app.tab);
}

window.addEventListener("hashchange", () => {
  const wanted = location.hash.slice(1);
  if (wanted !== app.tab && TABS.some(([k]) => k === wanted)) show(wanted);
});

start().catch((err) => {
  document.getElementById("view").replaceChildren(h("p", { class: "error" }, err.message));
});

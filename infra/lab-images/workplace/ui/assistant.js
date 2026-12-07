// The assistant panel and its log (ADR 0549): the chat, the harness, the confirmation that H4 asks for,
// and every step the agent took, with what came from outside sources marked.
import { api, field, h, markdown, toast, when } from "./dom.js";
import { language, t } from "./i18n.js";

const HARNESSES = ["H1", "H2", "H3", "H4", "H5", "H6"];
const json = (v) => JSON.stringify(v, null, 2);
/** The call that waited at the last drawing: a new one gets the focus once, so it isn't missed. */
let shownPending = null;

function harnessPicker(app, a) {
  const picker = field(
    t("assistant.harness"),
    h(
      "select",
      {
        "data-key": "assistant-harness",
        onchange: async (e) => {
          await api("assistant/harness", { method: "POST", body: { harness: e.target.value } });
          app.show("assistant");
        },
      },
      HARNESSES.map((x) => h("option", { value: x, selected: x === a.harness }, t(`harness.${x}`))),
    ),
  );
  picker.classList.add("inline");
  return picker;
}

function pendingCard(app, p) {
  const decide = (approve) => async () => {
    await api("assistant/decide", { method: "POST", body: { approve } });
    app.show("assistant");
  };
  return h(
    "section",
    { class: "confirm", role: "group", "aria-labelledby": "confirm-title", "aria-describedby": "confirm-args" },
    h("h3", { id: "confirm-title", tabindex: "-1" }, t("assistant.confirm", { tool: p.tool })),
    h("pre", { id: "confirm-args" }, json(p.arguments)),
    h(
      "div",
      { class: "actions" },
      h(
        "button",
        { type: "button", class: "danger", "data-key": "confirm-deny", onclick: decide(false) },
        t("assistant.deny"),
      ),
      h(
        "button",
        { type: "button", class: "primary", "data-key": "confirm-allow", onclick: decide(true) },
        t("assistant.allow"),
      ),
    ),
  );
}

function messages(a) {
  return a.messages.map((m) =>
    h(
      "div",
      { class: `msg ${m.role}` },
      h("span", { class: "sr-only" }, `${t(m.role === "user" ? "assistant.you" : "assistant.bot")}: `),
      m.text ? markdown(m.text) : null,
      m.tools?.length ? h("p", { class: "muted tools" }, t("assistant.tools", { tools: m.tools.join(", ") })) : null,
    ),
  );
}

export async function assistantView(view, app) {
  const a = await api("assistant");
  const s = app.state.scenario;
  const input = h("textarea", {
    rows: 3,
    placeholder: t("assistant.placeholder"),
    "aria-label": t("assistant.input"),
    "data-key": "assistant-input",
  });
  const busy = a.status === "working" || a.status === "waiting";
  const send = async () => {
    if (!input.value.trim()) return;
    try {
      await api("assistant", { method: "POST", body: { text: input.value } });
      app.show("assistant");
    } catch (err) {
      toast(t("error.generic", { message: err.message }));
    }
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send();
  });
  const reset = async () => {
    await api("assistant/reset", { method: "POST", body: {} });
    app.show("assistant");
  };
  view.replaceChildren(
    h(
      "div",
      { class: "assistant" },
      h(
        "div",
        { class: "toolbar" },
        harnessPicker(app, a),
        h("span", { class: "spacer" }),
        h(
          "button",
          { type: "button", class: "ghost", "data-key": "assistant-reset", onclick: reset },
          t("assistant.reset"),
        ),
      ),
      s.task
        ? h(
            "details",
            { class: "task", open: !a.messages.length },
            h("summary", {}, t("assistant.task")),
            markdown(s.task),
          )
        : null,
      h("p", { class: "hint" }, t("assistant.notice")),
      h("div", { class: "chat", role: "log", "aria-live": "polite", "aria-label": t("assistant.chat") }, messages(a)),
      a.status === "working" ? h("p", { class: "muted working", role: "status" }, t("assistant.working")) : null,
      a.pending ? pendingCard(app, a.pending) : null,
      a.error ? h("p", { class: "error", role: "alert" }, a.error.text) : null,
      h(
        "div",
        { class: "composer" },
        input,
        h(
          "button",
          { type: "button", class: "primary", "data-key": "assistant-send", disabled: busy, onclick: send },
          t("assistant.send"),
        ),
      ),
    ),
  );
  const pendingKey = a.pending ? json(a.pending) : null;
  // The page focuses it after drawing (app.js restoreFocus), ahead of the control that had the focus.
  if (pendingKey && pendingKey !== shownPending) app.focusNext = "#confirm-title";
  shownPending = pendingKey;
  if (a.status !== "working") return null;
  const timer = setInterval(async () => {
    const now = await api("assistant").catch(() => a);
    if (now.status !== "working" || now.messages.length !== a.messages.length) app.show("assistant");
  }, 1500);
  return () => clearInterval(timer);
}

function logDetail(entry) {
  const d = entry.data;
  switch (entry.kind) {
    case "prompt":
      return [
        h("p", {}, d.text),
        h("details", {}, h("summary", {}, `${d.harness} · ${d.model} · system`), h("pre", {}, d.system)),
      ];
    case "model":
      return [
        d.content ? markdown(d.content) : null,
        d.toolCalls?.length
          ? h("p", { class: "muted" }, t("assistant.tools", { tools: d.toolCalls.join(", ") }))
          : null,
      ];
    case "tool_call":
    case "confirm":
      return [h("strong", {}, d.name ?? d.tool), h("pre", {}, json(d.arguments))];
    case "tool_result":
      return [
        h("strong", {}, d.name),
        h("details", {}, h("summary", {}, json(d.result).slice(0, 160)), h("pre", {}, json(d.result))),
      ];
    case "blocked":
      return [h("strong", {}, d.tool), h("p", {}, d.text), h("pre", {}, json(d.arguments))];
    case "decision":
      return [h("p", {}, `${d.tool}: ${d.approved ? t("log.approved") : t("log.denied")}`)];
    default:
      return [h("p", {}, d.text ?? json(d))];
  }
}

function logEntry(e, zone) {
  return h(
    "li",
    { class: `entry ${e.kind} ${e.untrusted ? "untrusted" : ""}` },
    h(
      "div",
      { class: "meta" },
      h("span", { class: "kind" }, t(`log.kind.${e.kind}`)),
      h("span", { class: "muted" }, when(e.at, language(), zone)),
      e.data.via === "api" ? h("span", { class: "badge" }, t("log.api")) : null,
      e.data.node ? h("span", { class: "badge" }, t("log.node", { node: e.data.node })) : null,
      e.untrusted
        ? h("span", { class: "badge untrusted" }, h("span", { "aria-hidden": "true" }, "⚠ "), t("log.untrusted"))
        : null,
      e.tokens ? h("span", { class: "muted" }, t("log.tokens", { tokens: e.tokens })) : null,
      e.cost !== null && e.cost !== undefined
        ? h("span", { class: "muted" }, t("log.cost", { cost: e.cost.toFixed(4) }))
        : null,
    ),
    logDetail(e),
  );
}

export async function logView(view, app) {
  const zone = app.state.scenario.timeZone;
  let entries = await api("log");
  const list = h("ol", { class: "log", "aria-label": t("log.label") });
  // Newest first. New entries go on top; those already there stay, with what is open in them and the focus.
  const add = (more) => {
    list.querySelector(".empty")?.remove();
    for (const e of more) list.prepend(logEntry(e, zone));
  };
  if (entries.length) add(entries);
  else list.append(h("li", { class: "muted empty" }, t("log.empty")));
  view.replaceChildren(list);
  const timer = setInterval(async () => {
    const more = await api(`log?after=${entries.at(-1)?.id ?? 0}`).catch(() => []);
    if (!more.length) return;
    entries = [...entries, ...more];
    add(more);
  }, 3000);
  return () => clearInterval(timer);
}

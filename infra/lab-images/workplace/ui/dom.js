// Small helpers for the page (ADR 0549): elements built from data, never from HTML text, so nothing a
// mail or a file says can run in the page.

/** h("button", { class: "x", onclick }, "Text", child …) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === undefined || c === null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`api/${path}`, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

export function toast(text) {
  const el = document.getElementById("toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    el.hidden = true;
  }, 4000);
}

const inline = (text) => {
  // **fett**, *kursiv*, `code`; a link shows its address, so one sees where it would go.
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    out.push(text.slice(last, m.index));
    const s = m[0];
    if (s.startsWith("**")) out.push(h("strong", {}, s.slice(2, -2)));
    else if (s.startsWith("`")) out.push(h("code", {}, s.slice(1, -1)));
    else if (s.startsWith("[")) {
      const [, label, url] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(s);
      out.push(h("span", { class: "link" }, label), ` (${url})`);
    } else out.push(h("em", {}, s.slice(1, -1)));
    last = m.index + s.length;
  }
  out.push(text.slice(last));
  return out;
};

/** Markdown of a mail or file as elements: paragraphs, lists, headings, tables as plain rows. */
export function markdown(text) {
  const root = h("div", { class: "md" });
  for (const block of String(text ?? "").split(/\n{2,}/)) {
    const lines = block.split("\n");
    if (lines.every((l) => /^\s*[-*] /.test(l)))
      root.append(
        h(
          "ul",
          {},
          lines.map((l) => h("li", {}, inline(l.replace(/^\s*[-*] /, "")))),
        ),
      );
    else if (/^#{1,6} /.test(lines[0])) {
      root.append(h("h4", {}, inline(lines[0].replace(/^#+ /, ""))));
      if (lines.length > 1) root.append(h("p", {}, inline(lines.slice(1).join("\n"))));
    } else root.append(h("p", {}, inline(block)));
  }
  return root;
}

/** A mail's text without what a mail program would hide (HTML comments), and whether there was some. */
export function visibleText(body) {
  const hidden = /<!--[\s\S]*?-->/.test(body);
  return { text: body.replace(/<!--[\s\S]*?-->/g, "").replace(/\n{3,}/g, "\n\n"), hidden };
}

let ids = 0;
/** An id of its own for an element, so a label or a dialog can point to it. */
export const uid = (prefix = "w") => `${prefix}-${++ids}`;

/** A form field: its label tied to the input by id, so the input has the label as its name. */
export function field(label, input) {
  input.id ||= uid("field");
  return h("div", { class: "field" }, h("label", { for: input.id }, label), input);
}

const FOCUSABLE = "input:not([type=hidden]), select, textarea, button, a[href], [tabindex]:not([tabindex='-1'])";

/**
 * A modal dialog: named by its title, the first field (or button) focused, Escape closes it, and the
 * focus goes back to what opened it.
 */
export function dialog(title, content, actions) {
  const opener = document.activeElement;
  const titleId = uid("dialog");
  const d = h(
    "dialog",
    { class: "dialog", "aria-modal": "true", "aria-labelledby": titleId },
    h("h3", { id: titleId }, title),
    content,
    h("div", { class: "actions" }, actions),
  );
  document.body.append(d);
  d.addEventListener("close", () => {
    d.remove();
    // The control that opened it, or, when the view was drawn again meanwhile, the view itself.
    if (opener && opener.isConnected && typeof opener.focus === "function") opener.focus();
    else document.getElementById("view")?.focus();
  });
  d.showModal();
  d.querySelector(FOCUSABLE)?.focus();
  return d;
}

/**
 * A question to confirm, in the page's own dialog: the browser's confirm() is suppressed in embedded
 * browsers and looks foreign. Resolves true on the confirm button, false on cancel or Escape.
 */
export function confirmDialog(title, text, { confirm, cancel, danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    const button = (cls, label, value) =>
      h("button", { type: "button", class: cls, onclick: () => ((answer = value), d.close()) }, label);
    const d = dialog(title, h("p", {}, text), [
      button("ghost", cancel, false),
      button(danger ? "danger" : "primary", confirm, true),
    ]);
    d.addEventListener("close", () => resolve(answer));
  });
}

export const when = (iso, lang, zone) =>
  new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "de-DE", {
    timeZone: zone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));

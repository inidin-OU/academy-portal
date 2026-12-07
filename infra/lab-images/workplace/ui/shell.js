// The page's frame (ADR 0549): the tab list and where the keyboard focus goes after a view is drawn again.
import { h } from "./dom.js";

/**
 * The tab buttons: one in the tab order (the chosen one), the arrow keys, Home and End move between
 * them (WAI-ARIA tabs pattern); each names the panel it shows.
 */
export function tabButtons(keys, current, label, onPick) {
  const buttons = keys.map((key) =>
    h(
      "button",
      {
        type: "button",
        role: "tab",
        id: `tab-${key}`,
        "data-key": `tab-${key}`,
        "aria-controls": "view",
        "aria-selected": key === current ? "true" : "false",
        tabindex: key === current ? "0" : "-1",
        class: key === current ? "active" : "",
        onclick: () => onPick(key),
      },
      label(key),
    ),
  );
  buttons.forEach((b, i) =>
    b.addEventListener("keydown", (e) => {
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: buttons.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const next = buttons[(to + buttons.length) % buttons.length];
      next.focus();
      onPick(keys[buttons.indexOf(next)]);
    }),
  );
  return buttons;
}

/** What had the focus before the view is drawn again: its data-key, so the same control gets it back. */
export const focusedKey = () => document.activeElement?.getAttribute?.("data-key") ?? null;

/**
 * After drawing: the element a view asked for (`app.focusNext`, a selector), else the control that had
 * the focus, else nothing (the focus stays where it is).
 */
export function restoreFocus(app, key) {
  const wanted = app.focusNext ? document.querySelector(app.focusNext) : null;
  app.focusNext = null;
  const target = wanted ?? (key ? document.querySelector(`[data-key="${key}"]`) : null);
  if (target && typeof target.focus === "function") target.focus();
}

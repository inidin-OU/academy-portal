/** Server-rendered confirmation for an individual plan change, including paid and already ending add-ons. */
import type { RecurringAddonView } from "@academy/contracts";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { blockingAddons, PlanChangeAddons } from "./change-addons";

const at = "2027-01-15T12:00:00Z";
const row: RecurringAddonView = {
  id: "first",
  addon: "lab_node",
  plans: ["business"],
  status: "active",
  requestedAt: at,
  activeFrom: at,
  endsAt: null,
  interval: "month",
  unitCents: 24900,
};

/** Render the dialog's confirmation using the same filtering as the submit button. */
function render(recurringAddons: RecurringAddonView[]) {
  const rows = blockingAddons({ recurringAddons, catalogue: [] }, "pro", at);
  return renderToStaticMarkup(
    h(I18nProvider, null, h(PlanChangeAddons, { rows, at, checked: false, busy: false, onChange: () => {} })),
  );
}
it("lists each affected node and starts with its cancellation unconfirmed", () => {
  const html = render([row, { ...row, id: "second", status: "requested" }]);
  expect(html.match(/<li>/g)).toHaveLength(2);
  expect(html).toContain('type="checkbox"');
  expect(html).not.toContain('checked=""');
  expect(html).toContain("2027");
});
it("needs no confirmation for eligible or independently ending nodes", () => {
  expect(
    render([
      { ...row, status: "ending", endsAt: at },
      { ...row, plans: ["pro"] },
    ]),
  ).toBe("");
});
it("shows a later paid date and prevents consent to an earlier cancellation", () => {
  const html = render([{ ...row, status: "ending", endsAt: "2027-02-16T12:00:00Z" }]);
  expect(html).toContain("2027");
  expect(html).not.toContain('type="checkbox"');
});

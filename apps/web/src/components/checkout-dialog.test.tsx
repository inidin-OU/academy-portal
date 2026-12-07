import { createElement as h, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { CheckoutDialog, OrderButton } from "./checkout-dialog";
import type { PaymentOptions } from "@academy/contracts";
import { PayOnInvoice } from "./pay-on-invoice";
import { PayWithKlarna } from "./pay-with-klarna";
import { ContentWaiverBoxes, NO_CONTENT_WAIVER, WithdrawalWaiverBox, contentWaiverGiven } from "./withdrawal-waiver";

const noop = () => {};

// The window as a page fills it, with the boxes as they start (nothing ticked) and the order button
// locked the way the pages lock it.
function render(waiver: ReactNode, ready: boolean, withVoucher: string | null = null, more?: ReactNode) {
  return renderToStaticMarkup(
    h(
      I18nProvider,
      null,
      h(CheckoutDialog, {
        open: true,
        onClose: noop,
        summary: { title: "Python for beginners", when: "3 December 2026, 10:00", total: "€29.00", withVoucher },
        dataNotice: h("p", null, "DATA"),
        voucher: h("p", null, "VOUCHER"),
        vat: h("p", null, "VAT"),
        seller: h("p", null, "SELLER"),
        waiver,
        order: h(OrderButton, { ready, busy: false, onClick: noop, children: "Buy for €29.00" }),
        more: more ?? h("p", null, "INVOICE KLARNA"),
      }),
    ),
  );
}
const parts = (html: string) => [...html.matchAll(/data-part="([a-z]+)"/g)].map((m) => m[1]);
const orderButton = (html: string) => /<button[^>]*>Buy for €29\.00<\/button>/.exec(html)![0];

describe("buying in a window (P16)", () => {
  it("puts what is bought and its total first and every notice above the order buttons", () => {
    const html = render(
      h(ContentWaiverBoxes, { twoStep: true, seller: "Acme", value: NO_CONTENT_WAIVER, onChange: noop }),
      false,
    );
    expect(parts(html)).toEqual(["summary", "data", "voucher", "vat", "seller", "waiver", "order", "more"]);
    expect(html).toContain("Python for beginners");
    expect(html).toContain("3 December 2026, 10:00");
    expect(html).toContain("Total price: €29.00");
    // The window is named by its title (a modal <dialog>, opened with showModal()).
    const labelledBy = /<dialog[^>]*aria-labelledby="([^"]+)"/.exec(html)![1];
    expect(html).toContain(`id="${labelledBy}"`);
  });

  it("shows the total after a checked voucher", () => {
    const html = render(null, true, "€19.00");
    expect(html).toContain("Total price with your voucher: €19.00");
    expect(html).not.toContain("Total price: €29.00");
  });

  it("ticks no box and keeps the order button locked until the required boxes are ticked", () => {
    for (const twoStep of [true, false]) {
      const html = render(
        h(ContentWaiverBoxes, { twoStep, seller: "Acme", value: NO_CONTENT_WAIVER, onChange: noop }),
        contentWaiverGiven(twoStep, NO_CONTENT_WAIVER),
      );
      const boxes = [...html.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)].map((m) => m[0]);
      expect(boxes).toHaveLength(twoStep ? 2 : 1);
      for (const box of boxes) expect(box).not.toMatch(/\schecked=""/);
      expect(orderButton(html)).toMatch(/\sdisabled=""/);
    }
    // Ticked: the button opens.
    expect(contentWaiverGiven(true, { waiver: true, acknowledged: true })).toBe(true);
    expect(orderButton(render(null, true))).not.toMatch(/\sdisabled=""/);
    // A live session within the 14 days: its one box starts unticked, the button locked.
    const session = render(h(WithdrawalWaiverBox, { kind: "service", checked: false, onChange: noop }), false);
    expect(session).not.toMatch(/<input[^>]*type="checkbox"[^>]*\schecked=""/);
    expect(orderButton(session)).toMatch(/\sdisabled=""/);
  });

  it("keeps every notice above all three order buttons, and on invoice and with Klarna they say ordering means paying and stay locked without the boxes", () => {
    // Both other ways offered, with their forms open (Klarna asking for the address here).
    const options: PaymentOptions = {
      checkout: true,
      invoice: { dueDays: 14, access: "booking", vat: { mode: "included", reason: null } },
      klarna: { address: true },
    };
    const ways = (waiver: boolean, waiverAcknowledged: boolean) =>
      h(
        "div",
        null,
        h(PayOnInvoice, { token: "t", kind: "course", id: "c1", options, waiver, waiverAcknowledged, startOpen: true }),
        h(PayWithKlarna, {
          token: "t",
          kind: "course",
          id: "c1",
          options,
          waiver,
          waiverAcknowledged,
          startOpen: true,
        }),
      );
    const html = render(
      h(ContentWaiverBoxes, { twoStep: true, seller: "Acme", value: NO_CONTENT_WAIVER, onChange: noop }),
      false,
      null,
      ways(false, false),
    );
    const at = (text: string) => html.indexOf(text);
    const invoice = /<button[^>]*>Order with obligation to pay \(on invoice\)<\/button>/.exec(html)?.[0];
    const klarna = /<button[^>]*>Order with obligation to pay \(Klarna\)<\/button>/.exec(html)?.[0];
    expect(invoice).toBeDefined();
    expect(klarna).toBeDefined();
    // Every notice and the boxes come before the first order button, so they stand above all three.
    const firstOrder = Math.min(at("Buy for €29.00"), at(invoice!), at(klarna!));
    for (const part of ["Total price: €29.00", "DATA", "VOUCHER", "VAT", "SELLER", 'type="checkbox"'])
      expect(at(part)).toBeLessThan(firstOrder);
    expect(at("Buy for €29.00")).toBeLessThan(at(invoice!));
    // Locked without the boxes, all three.
    expect(orderButton(html)).toMatch(/\sdisabled=""/);
    expect(invoice).toMatch(/\sdisabled=""/);
    expect(klarna).toMatch(/\sdisabled=""/);
    // With the boxes ticked, the other two open.
    const ticked = render(null, true, null, ways(true, true));
    expect(/<button[^>]*>Order with obligation to pay \(on invoice\)<\/button>/.exec(ticked)![0]).not.toMatch(
      /\sdisabled=""/,
    );
    expect(/<button[^>]*>Order with obligation to pay \(Klarna\)<\/button>/.exec(ticked)![0]).not.toMatch(
      /\sdisabled=""/,
    );
  });
});

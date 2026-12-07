/** Checks the price shown on course and event cards and the formatter used by their checkout. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { makeI18n, useI18n } from "@/lib/i18n";
import de from "@/lib/i18n/messages/de";
import en from "@/lib/i18n/messages/en";
import { isPaid, PriceTag, usePrice } from "./catalog-price";

vi.mock("@/lib/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/i18n")>()),
  useI18n: vi.fn(),
}));

function chooseLanguage(locale: "en" | "de") {
  const messages = { en, de };
  vi.mocked(useI18n).mockReturnValue(makeI18n(locale, messages[locale], vi.fn(), { zone: "UTC", setZone: vi.fn() }));
}

it.each([
  { cents: null, locale: "en", label: "Free" },
  { cents: 0, locale: "de", label: "Kostenlos" },
] as const)("shows $label for a $cents-cent offer in $locale", ({ cents, locale, label }) => {
  chooseLanguage(locale);
  const course = { priceCents: cents, currency: "eur" };
  expect(isPaid(course)).toBe(false);
  expect(renderToStaticMarkup(createElement(PriceTag, { course }))).toContain(`>${label}</span>`);
});

it.each([
  { cents: 1, currency: "usd", locale: "en", expected: "$0.01" },
  { cents: 123456, currency: "gbp", locale: "en", expected: "£1,234.56" },
  { cents: 123456, currency: "eur", locale: "de", expected: "1.234,56\u00a0€" },
] as const)("shows $cents cents in $currency using $locale formatting on the card and in checkout", (offer) => {
  chooseLanguage(offer.locale);
  const course = { priceCents: offer.cents, currency: offer.currency };
  function CheckoutPrice() {
    const format = usePrice();
    return createElement("output", null, format(offer.cents, offer.currency));
  }
  expect(isPaid(course)).toBe(true);
  expect(renderToStaticMarkup(createElement(PriceTag, { course }))).toContain(`>${offer.expected}</span>`);
  expect(renderToStaticMarkup(createElement(CheckoutPrice))).toBe(`<output>${offer.expected}</output>`);
});

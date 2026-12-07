import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { SellerNotice } from "./seller-notice";

type Props = ComponentProps<typeof SellerNotice>;
const base: Props = {
  of: "course",
  paid: true,
  seller: "organisation",
  organisation: "Acme",
  slug: "acme",
  legal: { sales: { url: "https://example.com/sales" }, withdrawal: { url: "https://example.com/withdrawal" } },
};

// The notice's paragraphs as a reader sees them (English, the first render), one string each.
const paragraphs = (props: Partial<Props>) =>
  [
    ...renderToStaticMarkup(
      createElement(I18nProvider, null, createElement(SellerNotice, { ...base, ...props })),
    ).matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g),
  ].map((m) =>
    m[1]!
      .replace(/<[^>]+>/g, "")
      .replace(/&#x27;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim(),
  );

describe("the seller notice on a public page (ADR 0250)", () => {
  it("names the organisation as seller of a course, that it is a business, what is needed and its texts", () => {
    const p = paragraphs({});
    expect(p[0]).toBe("Seller: Acme");
    expect(p[1]).toMatch(/^Acme sells as a business, so your rights as a consumer apply/);
    expect(p[2]).toBe(
      "What you need: a current web browser and an internet connection. The course works on a phone too.",
    );
    expect(p[3]).toMatch(/^Your contract for this course is with Acme\. Its texts apply to it:/);
    expect(p[4]).toMatch(/^The Academy's terms of use and privacy policy apply to using the Academy\./);
  });

  it("names the Academy when it resells, with its own terms of sale and withdrawal information", () => {
    const p = paragraphs({ seller: "platform" });
    expect(p[0]).toBe("Sold by the Academy on behalf of Acme");
    expect(p[3]).toMatch(/^Your contract for this course is with the Academy;/);
    expect(p[3]).toContain("Terms of sale");
    expect(p[3]).toContain("Right of withdrawal");
  });

  it("only says whose privacy notice applies when joining for free", () => {
    const p = paragraphs({ paid: false });
    expect(p).toHaveLength(2);
    expect(p[0]).toMatch(/^Joining Acme: its privacy notice says what it does with your data\./);
  });

  it("names a live session where a course is named, and no browser for one in person", () => {
    const online = paragraphs({ of: "session" });
    expect(online[0]).toBe("Seller: Acme");
    expect(online[1]).toMatch(/Acme answers for the session and for these rights;/);
    expect(online[2]).toBe(
      "What you need: a current web browser and an internet connection. The session works on a phone too.",
    );
    expect(online[3]).toMatch(/^Your contract for this session is with Acme\. Its texts apply to it:/);
    const inPerson = paragraphs({ of: "session", online: false });
    expect(inPerson).toHaveLength(4);
    expect(inPerson.some((x) => x.startsWith("What you need"))).toBe(false);
    const resold = paragraphs({ of: "session", seller: "platform" });
    expect(resold[1]).toMatch(/The Academy answers for them; Acme provides the session\./);
    expect(resold[3]).toMatch(/^Your contract for this session is with the Academy;.*Acme provides the session\./);
  });
});

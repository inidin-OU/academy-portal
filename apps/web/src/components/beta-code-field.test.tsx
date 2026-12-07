import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { BetaCodeField, betaBadge, betaCodeRequired } from "./beta-code-field";

// The closed beta (ADR 0401): the sign-up pages' code field and the sign-in page's "Beta" badge follow
// one source, the server's `betaMode` (in `GET /v1/auth/methods` as `betaCode`).
const codeField = () =>
  renderToStaticMarkup(
    createElement(I18nProvider, null, createElement(BetaCodeField, { value: "", onChange: () => {} })),
  );

describe("the closed beta on the sign-up and sign-in pages", () => {
  it("is on only when the server says so; unknown or missing methods count as off", () => {
    expect(betaCodeRequired({ betaCode: true })).toBe(true);
    expect(betaCodeRequired({ betaCode: false })).toBe(false);
    expect(betaCodeRequired({})).toBe(false);
    expect(betaCodeRequired(null)).toBe(false);
    expect(betaCodeRequired(undefined)).toBe(false);
  });

  it("makes the code field mandatory while the beta is on", () => {
    const html = codeField();
    expect(html).toMatch(/<input[^>]*data-testid="beta-code"[^>]*>/);
    expect(/<input[^>]*data-testid="beta-code"[^>]*>/.exec(html)![0]).toMatch(/\brequired=""/);
  });

  it("shows the Beta badge with the beta on, and none with it off", () => {
    expect(betaBadge({ betaCode: true }, "Beta")).toBe("Beta");
    expect(betaBadge({ betaCode: false }, "Beta")).toBeUndefined();
    expect(betaBadge(null, "Beta")).toBeUndefined();
  });
});

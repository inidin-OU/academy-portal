import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MentorScope } from "@academy/contracts";
import en from "@/lib/i18n/messages/en/mentor";
import { I18nProvider } from "@/lib/i18n";
import { MentorNotCovered } from "./mentor-not-covered";

// The note under an answer that found nothing (ADR 0212): worded for the area asked about, and only
// course questions are offered a learning path; company knowledge and its drafts (ADR 0540) are not.
const noop = () => {};
const render = (scope?: string) =>
  renderToStaticMarkup(h(I18nProvider, null, h(MentorNotCovered, { scope: scope as MentorScope, onPlan: noop })));
// The markup escapes the apostrophe.
const shown = (text: string) => text.replace(/'/g, "&#x27;");

describe("the note when nothing was found", () => {
  it("says the course material doesn't cover it, and offers to plan a learning path", () => {
    const html = render("courses");
    expect(html).toContain(shown(en.notFound));
    expect(html).toContain('data-testid="mentor-plan-course"');
    expect(html).toContain(en.scope.plan);
  });

  it("says nothing was found in the organisation's knowledge, without a learning path", () => {
    const html = render("knowledge");
    expect(html).toContain(shown(en.notFoundKnowledge));
    expect(html).not.toContain(shown(en.notFound));
    expect(html).not.toContain('data-testid="mentor-plan-course"');
  });

  it("stays neutral, without a learning path, where the area is missing or unknown", () => {
    for (const scope of [undefined, "plan", "something-new"]) {
      const html = render(scope);
      expect(html).toContain(shown(en.notFoundOther));
      expect(html).not.toContain(shown(en.notFound));
      expect(html).not.toContain(shown(en.notFoundKnowledge));
      expect(html).not.toContain('data-testid="mentor-plan-course"');
    }
  });
});

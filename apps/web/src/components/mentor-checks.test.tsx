import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MentorMessage } from "@academy/contracts";
import { I18nProvider } from "@/lib/i18n";
import { MessageSender } from "./mentor-draft";

// Under an answer from the knowledge (ADR 0542): how the system calculated, on request, and the note on
// figures without ground. Made-up development cases, not the withheld test set.
const noop = () => {};
const answer = (more: Partial<MentorMessage>): MentorMessage => ({
  id: "m1",
  role: "assistant",
  text: "Bis Mittwoch, 23. Dezember 2026.",
  citations: [],
  grounded: true,
  feedback: null,
  createdAt: "2026-12-02T10:00:00.000Z",
  ...more,
});
const render = (m: MentorMessage) =>
  renderToStaticMarkup(h(I18nProvider, null, h(MessageSender, { message: m, token: "t", setMessages: noop })));

describe("the calculations under an answer from the knowledge", () => {
  it("shows each calculation with its result, its zone and what it rests on, folded", () => {
    const html = render(
      answer({
        calculations: [
          {
            expression: "today 17:00",
            result: "Wednesday, 2 December 2026 at 17:00 (UTC)",
            gap: null,
            zone: "UTC",
            notes: ["zone_of_organisation", "today_of_person"],
          },
        ],
      }),
    );
    expect(html).toContain('data-testid="answer-calculations"');
    expect(html).toContain("<details");
    expect(html).toContain("How the system calculated");
    expect(html).toContain("today 17:00");
    expect(html).toContain("time zone UTC");
    expect(html).toContain("your organisation&#x27;s");
    expect(html).not.toContain("today_of_person");
  });

  it("names why a calculation wasn't done, with the value it is about", () => {
    const html = render(
      answer({
        calculations: [
          { expression: "today + 14 days", result: null, gap: "unit_missing", gapValue: "14", zone: null, notes: [] },
        ],
      }),
    );
    expect(html).toContain("the sources give “14” without a unit");
  });

  it("names figures without ground in a note, and shows nothing for an answer without checks", () => {
    const html = render(answer({ figuresChecked: [{ figure: "30 days", reason: "not_in_sources" }] }));
    expect(html).toContain('data-testid="figures-note"');
    expect(html).toContain("30 days");
    expect(html).not.toContain("answer-calculations");
    expect(render(answer({}))).toBe("");
  });

  it("goes with a draft's actions and the sender's note", () => {
    const html = render(answer({ senderChecked: true, figuresChecked: [{ figure: "12 kg", reason: "unit_added" }] }));
    expect(html).toContain('data-testid="sender-note"');
    expect(html).toContain('data-testid="figures-note"');
  });
});

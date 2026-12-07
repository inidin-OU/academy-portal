import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MentorMessage } from "@academy/contracts";
import { I18nProvider } from "@/lib/i18n";
import { DraftComposer, fromSender, MessageSender, OPEN, toSender } from "./mentor-draft";

// Drafts from the knowledge with a sender chosen in a field (ADR 0540): what the fields send, and
// what shows under a draft or an answer whose sender the server replaced.
const noop = () => {};
const answer = (more: Partial<MentorMessage>): MentorMessage => ({
  id: "m1",
  role: "assistant",
  text: "Guten Tag,\n\nViele Grüße\n[Ihr Name]",
  citations: [],
  grounded: true,
  feedback: null,
  createdAt: "2026-12-02T10:00:00.000Z",
  ...more,
});
const render = (node: ReturnType<typeof h>) => renderToStaticMarkup(h(I18nProvider, null, node));

describe("the sender's fields", () => {
  it("send a sender only when its required field is filled, without empty name or role", () => {
    expect(toSender(OPEN)).toEqual({ kind: "open" });
    expect(toSender({ kind: "me", name: "ignored", role: "  " })).toEqual({ kind: "me" });
    expect(toSender({ kind: "me", name: "", role: "Service" })).toEqual({ kind: "me", role: "Service" });
    expect(toSender({ kind: "named", name: " ", role: "Lager" })).toBeNull();
    expect(toSender({ kind: "named", name: "Jonas Berg", role: "" })).toEqual({ kind: "named", name: "Jonas Berg" });
    expect(toSender({ kind: "practice", name: "Rana Haddad", role: "" })).toBeNull();
    expect(toSender({ kind: "practice", name: "", role: "Schichtleitung" })).toEqual({
      kind: "practice",
      role: "Schichtleitung",
    });
  });

  it("show a stored sender as it was chosen", () => {
    for (const s of [
      { kind: "open" },
      { kind: "me", role: "Service" },
      { kind: "named", name: "Jonas Berg", role: "Lager" },
      { kind: "practice", role: "Schichtleitung", name: "Rana Haddad" },
    ] as const)
      expect(toSender(fromSender(s))).toEqual(s);
  });

  it("appear above the question only once the draft mode is on", () => {
    const off = render(h(DraftComposer, { on: false, onToggle: noop, value: OPEN, onChange: noop }));
    expect(off).toContain("Write as a draft");
    expect(off).not.toContain('data-testid="draft-sender"');
    const on = render(
      h(DraftComposer, { on: true, onToggle: noop, value: { kind: "practice", name: "", role: "" }, onChange: noop }),
    );
    for (const label of ["Sender", "Leave open", "Myself", "Name or role", "Practice role", "Name", "Role"])
      expect(on).toContain(label);
    expect(on).toContain("gives nobody any rights");
  });
});

describe("under an answer from the knowledge", () => {
  it("a draft says it was not sent, a practice draft says so too, with its actions", () => {
    const draft = render(
      h(MessageSender, {
        message: answer({ draft: { sender: { kind: "open" } } }),
        token: "t",
        setMessages: noop,
      }),
    );
    expect(draft).toContain("Draft, not sent");
    expect(draft).toContain("Change sender");
    expect(draft).toContain("Copy");
    const practice = render(
      h(MessageSender, {
        message: answer({ draft: { sender: { kind: "practice", role: "Schichtleitung" } } }),
        token: "t",
        setMessages: noop,
      }),
    );
    expect(practice).toContain("Practice draft, not sent");
  });

  it("an answer whose sender the server replaced carries the note; any other answer nothing", () => {
    expect(
      render(h(MessageSender, { message: answer({ senderChecked: true }), token: "t", setMessages: noop })),
    ).toContain("A placeholder now stands there for the sender");
    expect(render(h(MessageSender, { message: answer({}), token: "t", setMessages: noop }))).toBe("");
  });
});

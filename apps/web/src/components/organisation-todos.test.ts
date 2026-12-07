import { describe, expect, it } from "vitest";
import { organisationTodoKinds } from "@academy/contracts";
import { todoHref } from "./organisation-todos";

// Each to-do leads to the part of the profile where it is done: whom the organisation serves is under
// General, its privacy notice and the texts its page lacks under Legal texts.
describe("where a to-do leads", () => {
  it("opens the part of the profile where it is done", () => {
    expect(todoHref("audience_unconfirmed")).toBe("/admin/organisation#profile/general");
    expect(todoHref("privacy_notice_missing")).toBe("/admin/organisation#profile/legal");
    expect(todoHref("legal_texts_missing")).toBe("/admin/organisation#profile/legal");
    expect(todoHref("content_notices_open")).toBe("/admin/reported-content");
  });

  it("names a part for every kind", () => {
    for (const kind of organisationTodoKinds) expect(todoHref(kind)).toMatch(/^\/admin\//);
  });
});

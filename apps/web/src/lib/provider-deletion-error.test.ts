import { describe, expect, it } from "vitest";
import { parseDeletionError } from "./provider-deletion-error";

describe("a failed deletion at a provider", () => {
  it("reads the code the API stores", () => {
    expect(parseDeletionError("not_connected")).toEqual({ code: "not_connected", detail: "" });
    expect(parseDeletionError("key_refused")).toEqual({ code: "key_refused", detail: "" });
  });

  it("keeps the provider's own answer apart", () => {
    expect(parseDeletionError("provider_refused: avatar is a stock avatar")).toEqual({
      code: "provider_refused",
      detail: "avatar is a stock avatar",
    });
  });

  it("understands entries from before the codes", () => {
    expect(parseDeletionError("HeyGen is no longer connected (Administration → Integrations)").code).toBe(
      "not_connected",
    );
    expect(parseDeletionError("Synthesia no longer accepts the saved key").code).toBe("key_refused");
  });

  it("leaves anything else as the provider's text", () => {
    expect(parseDeletionError("HeyGen 503: busy")).toEqual({ code: null, detail: "HeyGen 503: busy" });
  });
});

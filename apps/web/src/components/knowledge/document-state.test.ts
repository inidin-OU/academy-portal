import { describe, expect, it } from "vitest";
import { knowledgeDocumentStatuses } from "@academy/contracts";
import { statusTone } from "./document-state";

describe("a document status's colour (ADR 0494)", () => {
  it("reads at a glance: done green, waiting for a person amber, failed red, left out blue, being read brand, waiting grey", () => {
    expect(Object.fromEntries(knowledgeDocumentStatuses.map((s) => [s, statusTone(s)]))).toEqual({
      awaiting_content: "slate",
      pending: "slate",
      processing: "brand",
      quarantined: "amber",
      ready: "success",
      review: "amber",
      excluded: "blue",
      skipped: "slate",
      failed: "red",
    });
  });
});

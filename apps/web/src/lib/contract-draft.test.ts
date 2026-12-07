import { describe, expect, it } from "vitest";
import type { DataProcessingDetailsInput } from "@academy/contracts";
import { contractFormOf, refreshContractForm } from "./contract-draft";

const details: DataProcessingDetailsInput = {
  legalName: "Example OÜ",
  address: "Main street 1, UTC",
  representativeName: "Ada Example",
  representativeRole: "Board member",
  privacyContactName: "Ada Example",
  privacyContactEmail: "privacy@example.test",
  instructionContacts: [{ name: "Ada Example", email: "ada@example.test" }],
};

describe("contract details while the export poll looks again", () => {
  it("fills the form from the server, with empty strings for missing optional fields", () => {
    const { base, draft } = contractFormOf(details);
    expect(draft).toBe(base);
    expect(draft).toMatchObject({ registrationNumber: "", vatNumber: "", dpoName: "", specialCategories: false });
  });

  it("takes the server's details while nothing was typed", () => {
    const changed = { ...details, legalName: "Example AS" };
    expect(refreshContractForm(contractFormOf(details), changed).draft.legalName).toBe("Example AS");
    expect(refreshContractForm(null, changed).draft.legalName).toBe("Example AS");
  });

  it("keeps what the person is typing and only moves the base", () => {
    const form = contractFormOf(details);
    const typing = { ...form, draft: { ...form.draft, vatNumber: "EE10", address: "Side street 2" } };
    const next = refreshContractForm(typing, { ...details, legalName: "Example AS" });
    expect(next.draft).toEqual(typing.draft);
    expect(next.base.legalName).toBe("Example AS");
  });

  it("counts edited contacts and ticks as typing", () => {
    const form = contractFormOf(details);
    const contacts = { ...form, draft: { ...form.draft, instructionContacts: [] } };
    expect(refreshContractForm(contacts, details).draft.instructionContacts).toEqual([]);
    const tick = { ...form, draft: { ...form.draft, specialCategories: true } };
    expect(refreshContractForm(tick, details).draft.specialCategories).toBe(true);
  });

  it("treats a field typed back to its saved value as unchanged", () => {
    const form = contractFormOf(details);
    const back = { ...form, draft: { ...form.draft, legalName: details.legalName } };
    const changed = { ...details, legalName: "Example AS" };
    expect(refreshContractForm(back, changed).draft.legalName).toBe("Example AS");
  });
});

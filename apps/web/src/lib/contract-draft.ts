import type { DataProcessingDetailsInput } from "@academy/contracts";

/** The contract details form (Admin → Organisation → Contracts → Details), every field filled. */
export type ContractDraft = Required<Omit<DataProcessingDetailsInput, "instructionContacts" | "specialCategories">> & {
  instructionContacts: { name: string; email: string }[];
  specialCategories: boolean;
};

export const contractDraftOf = (d: DataProcessingDetailsInput): ContractDraft => ({
  legalName: d.legalName,
  address: d.address,
  registrationNumber: d.registrationNumber ?? "",
  vatNumber: d.vatNumber ?? "",
  representativeName: d.representativeName,
  representativeRole: d.representativeRole,
  privacyContactName: d.privacyContactName,
  privacyContactEmail: d.privacyContactEmail,
  dpoName: d.dpoName ?? "",
  dpoEmail: d.dpoEmail ?? "",
  instructionContacts: (d.instructionContacts ?? []).map((c) => ({ name: c.name, email: c.email })),
  specialCategories: d.specialCategories ?? false,
});

const sameDraft = (a: ContractDraft, b: ContractDraft) =>
  JSON.stringify(Object.entries(a).sort(([x], [y]) => x.localeCompare(y))) ===
  JSON.stringify(Object.entries(b).sort(([x], [y]) => x.localeCompare(y)));

/**
 * The form as typed (`draft`) next to the details it was filled from (`base`), so a later look at the
 * server can tell whether the person changed anything.
 */
export type ContractForm = { base: ContractDraft; draft: ContractDraft };

/** Fill the form from the details the server just sent, dropping anything typed (load, save). */
export const contractFormOf = (details: DataProcessingDetailsInput): ContractForm => {
  const base = contractDraftOf(details);
  return { base, draft: base };
};

/**
 * A background look at the server (the export poll): take its details only while nothing was typed,
 * else keep the person's edits and just remember the new details as the base.
 */
export const refreshContractForm = (form: ContractForm | null, details: DataProcessingDetailsInput): ContractForm => {
  const next = contractFormOf(details);
  if (!form || sameDraft(form.draft, form.base)) return next;
  return { base: next.base, draft: form.draft };
};

/** Normalizes the legal sources stored in an organisation profile. */
import {
  ORGANISATION_LEGAL_DOCUMENTS,
  type OrganisationLegalOwnText,
  type OrganisationLegalSource,
  type OrganisationLegalTexts,
} from "@academy/contracts";

/** The documents as stored, without anything an older or hand-edited row may hold beside them. */
export const legalOf = (stored: Record<string, unknown> | null): OrganisationLegalTexts =>
  Object.fromEntries(
    ORGANISATION_LEGAL_DOCUMENTS.flatMap((k): [string, OrganisationLegalSource][] => {
      const v = stored?.[k] as
        Partial<{ termlyId: string; url: string; text: Partial<OrganisationLegalOwnText> }> | undefined;
      const t = v?.text;
      if (
        t &&
        typeof t.markdown === "string" &&
        typeof t.html === "string" &&
        typeof t.updatedAt === "string" &&
        t.html
      )
        return [[k, { text: { markdown: t.markdown, html: t.html, updatedAt: t.updatedAt } }]];
      return v?.termlyId ? [[k, { termlyId: v.termlyId }]] : v?.url ? [[k, { url: v.url }]] : [];
    }),
  );

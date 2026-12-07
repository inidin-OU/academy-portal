/**
 * The helpers around the data processing agreement that need none of its text: the controller as a
 * party, and the plain text of the sections for the agreement's fingerprint.
 */
import type { DataProcessingDetails, DpaParty, DpaSection } from "@academy/contracts";

/** The controller as a party, from the organisation's details. */
export function controllerOf(d: DataProcessingDetails | null, fallbackName: string): DpaParty {
  return {
    legalName: d?.legalName || fallbackName,
    address: d
      ? d.address
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
      : [],
    registrationNumber: d?.registrationNumber || null,
    vatNumber: d?.vatNumber || null,
    representative: d ? `${d.representativeName}, ${d.representativeRole}` : null,
    privacyContact: d ? `${d.privacyContactName}, ${d.privacyContactEmail}` : null,
    dpo: d?.dpoName ? `${d.dpoName}${d.dpoEmail ? `, ${d.dpoEmail}` : ""}` : null,
  };
}

/** Plain text of the agreement, for its fingerprint. */
export const dpaText = (sections: DpaSection[]) =>
  sections
    .map((s) =>
      [
        s.title,
        ...s.items.map((i) =>
          i.kind === "p"
            ? i.text
            : i.kind === "list"
              ? i.items.join("\n")
              : [i.head, ...i.rows].map((r) => r.join(" | ")).join("\n"),
        ),
      ].join("\n"),
    )
    .join("\n\n");

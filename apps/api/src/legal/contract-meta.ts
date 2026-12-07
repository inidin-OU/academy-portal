import type { ContractKind } from "@academy/contracts";
import { operatorParty, type OperatorRow } from "../operator/operator.js";
import { dpaFacts, dpaVersion } from "./dpa.js";
import { TERMS_VERSION } from "./terms.js";

/** The contracts' versions now, and what the operator still has to fill in before they can be accepted (ADR 0269). */
export function contractMeta(o: OperatorRow): {
  versions: Record<ContractKind, string>;
  open: Record<ContractKind, string[]>;
} {
  const party = operatorParty(o);
  const terms = [
    ...(party.legalName ? [] : ["the operator's legal name (company_name)"]),
    ...(party.address.length ? [] : ["the operator's address (address)"]),
    ...(o.governingLaw && o.courts ? [] : ["the governing law and the courts (governing_law, courts)"]),
  ];
  return { versions: { terms: TERMS_VERSION, dpa: dpaVersion(o) }, open: { terms, dpa: dpaFacts(o).openPoints } };
}

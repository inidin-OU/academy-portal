// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/badges";
import type { Widen } from "../../types";

export default {
  loading: "Caricamento del badge…",
  notFound: "Questo badge non esiste. Potrebbe essere stato ritirato oppure i dati del titolare sono stati eliminati.",
  issuedBy: "Rilasciato da {issuer} il {date}",
  issuedByNoDate: "Rilasciato da {issuer}",
  unknownIssuer: "un emittente sconosciuto",
  achievement: "Traguardo",
  course: "Corso completato",
  titles: {
    course: "{course}: corso completato",
    training: "{course}: formazione obbligatoria completata",
  },
  verified: "Verificato",
  verifiedHint: "Questo badge è autentico: è stato firmato dall’emittente e non è stato ritirato.",
  notValid: "Non valido",
  reasons: {
    expired: "Questo certificato è scaduto: la formazione va ripetuta.",
    revoked: "L’emittente ha ritirato questo badge.",
    unknown: "L’emittente non riconosce questo badge.",
    signature: "La firma del badge non corrisponde. Potrebbe essere stato modificato.",
    other: "Non è stato possibile verificare questo badge.",
  },
  checkTitle: "Verifica chi l’ha ottenuto",
  checkHint:
    "Inserisca un indirizzo email per vedere se questo badge è stato rilasciato a quell’indirizzo. L’indirizzo stesso non viene mai salvato nel badge.",
  check: "Verifica",
  isOwner: "Sì, questo badge è stato rilasciato a questo indirizzo email.",
  notOwner: "No, questo badge non è stato rilasciato a questo indirizzo email.",
  copy: "Copia il badge per un portafoglio digitale",
  copied: "Copiato",
  standard: "Open Badges 3.0: può aggiungerlo a qualsiasi portafoglio o profilo che accetti credenziali digitali.",
  validUntil: "Valido fino al {date}",
  certificate: {
    title: "Certificato",
    certifies: "Si certifica che",
    completed: "ha completato la formazione obbligatoria",
    completedOn: "Completata il",
    validUntil: "Valido fino al",
    result: "Risultato",
    team: "Team",
    pdf: "Scarica PDF",
    print: "Stampa o salva come PDF",
    verify: "Verifica online",
    verifyAt: "Verifica questo certificato su {url}",
    link: "Certificato",
  },
} satisfies Widen<typeof en>;

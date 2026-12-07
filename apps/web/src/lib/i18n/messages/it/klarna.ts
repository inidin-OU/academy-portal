// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/klarna";
import type { Widen } from "../../types";

export default {
  onPage: "Nella pagina di pagamento può pagare anche con Klarna.",
  choose: "Oppure paghi con Klarna",
  hint: "Klarna richiede il Suo nome e il Suo indirizzo di fatturazione. Li trasmettiamo al fornitore del servizio di pagamento per questo pagamento e non li conserviamo.",
  givenName: "Nome",
  familyName: "Cognome",
  street: "Via e numero civico",
  street2: "Riga 2 dell’indirizzo",
  postalCode: "Codice postale",
  city: "Città",
  country: "Paese (2 lettere, es. DE)",
  pay: "Ordina con obbligo di pagamento (con Klarna)",
  cancel: "Annulla",
} satisfies Widen<typeof en>;

// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/klarna";
import type { Widen } from "../../types";

export default {
  onPage: "Auf der Zahlungsseite können Sie auch mit Klarna bezahlen.",
  choose: "Oder mit Klarna bezahlen",
  hint: "Klarna braucht Ihren Namen und Ihre Rechnungsadresse. Wir geben sie für diese Zahlung an den Zahlungsanbieter weiter und speichern sie nicht.",
  givenName: "Vorname",
  familyName: "Nachname",
  street: "Straße und Hausnummer",
  street2: "Adresszusatz",
  postalCode: "Postleitzahl",
  city: "Ort",
  country: "Land (2 Buchstaben, z. B. DE)",
  pay: "Zahlungspflichtig bestellen (mit Klarna)",
  cancel: "Abbrechen",
} satisfies Widen<typeof en>;

// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/marketplace-seller";
import type { Widen } from "../../types";

export default {
  title: "Verkäuferdaten",
  complete: "vollständig",
  incomplete: "unvollständig",
  about:
    "Was die Plattform von Ihrer Organisation für Abrechnungen, Auszahlungen und ihren jährlichen Bericht über Verkäufer braucht. Steuernummer und IBAN werden verschlüsselt gespeichert und nur mit ihren letzten Zeichen angezeigt.",
  missing: "Für Auszahlungen fehlt noch: {fields}. Auszahlungen warten, bis die Angaben vollständig sind.",
  fields: {
    legal_name: "Firmenname",
    address: "Anschrift",
    country: "Land",
    tax_number: "Steuernummer",
    vat_number: "USt-IdNr.",
    registration_number: "Registernummer",
    iban: "IBAN",
  },
  labels: {
    legalName: "Firmenname",
    addressLine1: "Anschrift",
    addressLine2: "Anschrift (zweite Zeile)",
    postalCode: "Postleitzahl",
    city: "Ort",
    country: "Land (zwei Buchstaben, z. B. EE)",
    vatNumber: "USt-IdNr.",
    registrationNumber: "Registernummer",
    taxNumber: "Steuernummer",
    iban: "IBAN",
    vatNote: "Ihr Umsatzsteuerstatus, für die Abrechnungen",
  },
  stored: "Gespeichert: {hint}. Geben Sie eine neue ein, um sie zu ersetzen.",
  vatNoteHint:
    "In Ihren eigenen Worten, z. B. ob Sie Umsatzsteuer berechnen und nach welcher Regel. Steht auf den Abrechnungen.",
  save: "Verkäuferdaten speichern",
  edit: "Verkäuferdaten bearbeiten",
  saved: "Verkäuferdaten gespeichert.",
  selfBillingTitle: "Gutschriftverfahren",
  selfBillingAbout:
    "Die Plattform rechnet die Seite Ihrer Organisation selbst ab: Sie erhalten eine Abrechnung, statt eine Rechnung zu schreiben. Dafür braucht es Ihre Zustimmung; die Form regelt das für Sie geltende Recht.",
  agree: "Wir stimmen dem Gutschriftverfahren zu",
  agreed: "Zustimmung gespeichert.",
  agreedBy: "Zugestimmt von {name} am {date}",
  withdraw: "Zustimmung zurückziehen",
  withdrawn: "Zustimmung zurückgezogen.",
  chargesVat: "Wir berechnen Umsatzsteuer auf unsere Verkäufe",
  chargesVatHint:
    "Aus: Rechnungen, die Academy in Ihrem Namen ausstellt, tragen keine Umsatzsteuer; sagen Sie unten im Umsatzsteuerstatus, warum.",
} satisfies Widen<typeof en>;

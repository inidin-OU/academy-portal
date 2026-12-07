// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/mangopay";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Mangopay",
    about:
      "Die Plattform zahlt Ihren Anteil aus dem Marktplatz über Mangopay auf Ihr Bankkonto. Eröffnen Sie Ihr Konto bei Mangopay einmal: Sie authentifizieren sich dort, Mangopay prüft Ihre Organisation, und Sie bestätigen Ihr Bankkonto.",
    aboutAgency:
      "Ihre Organisation verkauft selbst: Käufer zahlen über Mangopay, die Plattform behält ihre Provision, und Ihr Anteil geht auf Ihr Bankkonto. Eröffnen Sie Ihr Konto bei Mangopay einmal: Sie authentifizieren sich dort, Mangopay prüft Ihre Organisation, und Sie bestätigen Ihr Bankkonto.",
    platformMissing: "Die Plattform hat Mangopay noch nicht eingerichtet.",
    connected: "eröffnet",
    notConnected: "nicht eröffnet",
    sellerMissing: "Mangopay braucht zuerst Ihre Verkäuferdaten: {fields}. Tragen Sie sie unter Verkäuferdaten ein.",
    form: {
      title: "Konto bei Mangopay eröffnen",
      intro:
        "Mangopay eröffnet das Konto Ihrer Organisation mit Ihren Verkäuferdaten und ihrer gesetzlichen Vertretung. Die Angaben zur Vertretung gehen nur an Mangopay; Academy speichert sie nicht. Mit der Eröffnung akzeptieren Sie die Bedingungen von Mangopay.",
      type: "Art der Organisation",
      types: {
        BUSINESS: "Unternehmen",
        ORGANIZATION: "Verein oder Stiftung",
        SOLETRADER: "Einzelunternehmen",
        PARTNERSHIP: "Personengesellschaft",
      },
      firstName: "Vorname der Vertretung",
      lastName: "Nachname der Vertretung",
      email: "E-Mail der Vertretung",
      birthday: "Geburtsdatum",
      nationality: "Staatsangehörigkeit (zwei Buchstaben, z. B. DE)",
      residence: "Wohnsitzland (zwei Buchstaben)",
      submit: "Konto eröffnen und authentifizieren",
    },
    steps: {
      authenticate: "Bei Mangopay authentifizieren",
      verify: "Organisation prüfen lassen",
      recipient: "Bankkonto bestätigen",
    },
    stepsAbout: {
      authenticate: "Die Vertretung bestätigt ihre Identität bei Mangopay (der Link gilt zehn Minuten).",
      verify: "Mangopay prüft die Organisation und ihre Unterlagen auf eigenen Seiten; das kann einige Tage dauern.",
      recipient:
        "Die IBAN aus Ihren Verkäuferdaten wird das Konto, auf das Mangopay auszahlt; Sie bestätigen es bei Mangopay.",
    },
    user: {
      ACTIVE: "Authentifiziert: ja",
      PENDING_USER_ACTION: "Authentifiziert: noch nicht",
    },
    verifiedOn: "Geprüft: ja",
    verifiedOff: "Geprüft: noch nicht",
    verification: "Prüfung: {status}",
    recipientOn: "Bankkonto bestätigt: ja",
    recipientOff: "Bankkonto bestätigt: noch nicht",
    ready: "Bereit: Zahlungen und Auszahlungen laufen über Mangopay.",
    checked: "Bei Mangopay geprüft am {date}",
    back: "Zurück von Mangopay. Der Stand unten wird neu bei Mangopay gelesen.",
    disconnect: "Konto vergessen",
    disconnectConfirm:
      "Ihr Mangopay-Konto in Academy vergessen? Verkäufe und Auszahlungen über Mangopay stoppen, bis es wieder eröffnet ist. Das Konto und das Geld in seinem Wallet bleiben bei Mangopay.",
  },
} satisfies Widen<typeof en>;

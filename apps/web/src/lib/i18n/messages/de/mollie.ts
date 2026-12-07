// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/mollie";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Mollie",
    about:
      "Die Plattform zahlt Ihren Marktplatz-Anteil auf Ihr eigenes Mollie-Konto. Verbinden Sie es einmal: Sie melden sich bei Mollie an (oder registrieren sich dort) und erlauben der Plattform, Zahlungen dorthin weiterzuleiten; Mollie zahlt auf Ihre Bank aus.",
    aboutAgency:
      "Ihre Organisation verkauft selbst: Käufer zahlen auf Ihr eigenes Mollie-Konto, die Plattform behält dabei ihre Provision ein. Verbinden Sie es einmal: Sie melden sich bei Mollie an (oder registrieren sich dort) und erlauben der Plattform, Zahlungen für Sie anzunehmen.",
    aboutOwn:
      "Verkaufen Sie über Ihr eigenes Mollie-Konto: Käufer zahlen darauf ein, Mollie zahlt auf Ihre Bank aus, und die Plattform nimmt keine Gebühr. Academy stellt die Rechnungen in Ihrem Namen aus. Verbinden Sie es einmal: Sie melden sich bei Mollie an (oder registrieren sich dort) und erlauben der Plattform, Zahlungen für Sie anzunehmen.",
    klarna: "Klarna ist in meinem Mollie-Konto aktiviert",
    klarnaHint:
      "Schalten Sie Klarna zuerst in Ihrem Mollie-Dashboard ein. Käufer geben dafür ihren Namen und ihre Rechnungsadresse an; Academy gibt sie an Mollie weiter und speichert sie nicht.",
    klarnaSaved: "Gespeichert.",
    subscriptionsHint:
      "Um Kursabonnements mit Mollie zu verkaufen, richten Sie die Verbindung erneut ein: Mollie fordert Sie dann auf, auch Kunden, Einzugsermächtigungen und Abonnements zuzulassen.",
    platformMissing: "Die Plattform hat Mollie noch nicht eingerichtet.",
    connected: "verbunden",
    notConnected: "nicht verbunden",
    connect: "Mit Mollie verbinden",
    reconnect: "Erneut verbinden",
    disconnect: "Trennen",
    disconnectConfirm:
      "Ihr Mollie-Konto trennen? Verkäufe und Auszahlungen über Mollie ruhen, bis Sie es wieder verbinden.",
    onboarding: {
      "needs-data": "Mollie braucht noch Angaben von Ihnen.",
      "in-review": "Mollie prüft Ihre Angaben.",
      completed: "Mollie hat Ihre Angaben geprüft.",
    },
    paymentsOn: "Nimmt Zahlungen an: ja",
    paymentsOff: "Nimmt Zahlungen an: noch nicht",
    settlementsOn: "Zahlt auf Ihre Bank aus: ja",
    settlementsOff: "Zahlt auf Ihre Bank aus: noch nicht",
    checked: "Bei Mollie geprüft am {date}",
    back: {
      done: "Ihr Mollie-Konto ist verbunden.",
      cancelled: "Das Verbinden wurde bei Mollie abgebrochen.",
      error: "Das Verbinden hat nicht geklappt. Bitte versuchen Sie es erneut.",
      taken: "Dieses Mollie-Konto ist bereits mit einer anderen Organisation verbunden.",
      inUse:
        "Mit Ihrem verbundenen Mollie-Konto werden weiterhin Kurskäufe abgewickelt, daher kann es noch nicht durch ein anderes Konto ersetzt werden.",
    },
  },
} satisfies Widen<typeof en>;

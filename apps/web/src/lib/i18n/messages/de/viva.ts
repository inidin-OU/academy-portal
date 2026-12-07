// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/viva";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Viva",
    about:
      "Die Plattform zahlt Ihren Anteil aus dem Marktplatz über Viva aus: Ein Auszahlungslauf überweist ihn auf Ihr Konto bei Viva, von dem Viva ihn auf Ihr Bankkonto auszahlt. Eröffnen Sie Ihr Konto bei Viva einmal: Academy legt es mit Ihren Verkäuferdaten an, und Sie vervollständigen es auf der Seite von Viva, wo Viva Ihre Organisation prüft.",
    aboutAgency:
      "Ihre Organisation verkauft selbst: Käufer zahlen über Viva an Sie, und Viva behält die Provision der Plattform von jeder Zahlung ein und gibt sie an die Plattform weiter. Eröffnen Sie Ihr Händlerkonto bei Viva einmal über die Einladung der Plattform; Viva prüft Ihre Organisation dort.",
    platformMissing: "Die Plattform hat Viva dafür noch nicht eingerichtet.",
    connected: "eröffnet",
    notConnected: "nicht eröffnet",
    kindMismatch:
      "Dieses Viva-Konto wurde für das andere Verkaufsmodell eröffnet. Entfernen Sie es mit „Konto vergessen“ aus Academy und eröffnen Sie das Konto dann neu.",
    sellerMissing: "Viva braucht zuerst Ihre Verkäuferdaten: {fields}. Tragen Sie sie unter Verkäuferdaten ein.",
    start: "Konto bei Viva eröffnen",
    continue: "Bei Viva weitermachen",
    verifiedOn: "Von Viva geprüft: ja",
    verifiedOff: "Von Viva geprüft: noch nicht",
    paymentsOn: "Nimmt Zahlungen an: ja",
    paymentsOff: "Nimmt Zahlungen an: noch nicht",
    demo: "Demo von Viva: Die Einladungsseite funktioniert dort nicht. Registrieren Sie sich in der Demo und geben Sie die Kontokennung {id} ein.",
    checked: "Bei Viva geprüft am {date}",
    ready: "Bereit: Ihr Anteil wird über Viva ausgezahlt.",
    readyAgency: "Bereit: Käufer zahlen über Viva an Sie.",
    back: "Zurück von Viva. Der Stand unten wird neu bei Viva gelesen.",
    disconnect: "Konto vergessen",
    disconnectConfirm:
      "Ihr Viva-Konto in Academy vergessen? Verkäufe und Auszahlungen über Viva stoppen, bis es wieder eröffnet ist. Das Konto und sein Guthaben bleiben bei Viva.",
  },
  own: {
    title: "Viva (Ihr eigenes Konto)",
    about:
      "Verkaufen Sie über Ihr eigenes Viva-Händlerkonto: Käufer zahlen direkt an Sie, die Plattform erhebt keine Gebühr, und die Academy stellt die Rechnungen in Ihrem Namen aus. Geben Sie die Zugangsdaten Ihres Kontos einmalig ein; die Academy überprüft diese bei Viva und richtet die Zahlungsquelle in Ihrem Konto ein. Kurspakete, Abonnements und Zahlung per Rechnung werden bei Viva nicht angeboten.",
    notConnected: "nicht verbunden",
    notReady: "noch nicht bereit",
    ready: "bereit",
    demo: "Viva-Demo",
    merchant: "Händler-ID: {id}",
    client: "Smart-Checkout-Client: {id} (Geheimnis {hint})",
    sourceOn: "Zahlungsquelle in Ihrem Viva-Konto: eingerichtet",
    sourceOff: "Zahlungsquelle in Ihrem Viva-Konto: noch nicht eingerichtet",
    checked: "Mit Viva überprüft am {date}",
    webhookTitle: "Webhook in Ihrem Viva-Dashboard",
    webhookHow:
      "Erstellen Sie in Ihrem Viva-Dashboard unter „Einstellungen“ → „API-Zugriff“ → „Webhooks“ für jedes dieser Ereignisse einen Webhook mit dieser Adresse: {events}. Viva überprüft die Adresse, sobald Sie sie speichern.",
    webhookUrl: "Webhook-Adresse",
    webhookChecked: "Viva hat die Adresse am {date} geprüft.",
    webhookWaiting:
      "Viva hat die Adresse noch nicht überprüft. Solange dies nicht erfolgt ist, können Sie nicht über Viva verkaufen.",
    webhookRefresh: "Aktualisieren",
    klarna: "Klarna ist in meinem Viva-Konto aktiviert",
    klarnaHint:
      "Aktivieren Sie Klarna zunächst bei Viva. Käufer sehen diese Option dann auf der Zahlungsseite von Viva.",
    credentialsHint:
      "Sie finden diese in Ihrem Viva-Dashboard unter „Einstellungen“ → „API-Zugriff“. Sie werden verschlüsselt gespeichert und ausschließlich hier eingegeben.",
    merchantId: "Händler-ID",
    apiKey: "API-Schlüssel",
    clientId: "Smart-Checkout-Client-ID",
    clientSecret: "Geheimer Schlüssel des Smart-Checkout-Clients",
    useDemo: "Dies ist ein Konto in der Viva-Demo (zum Ausprobieren)",
    save: "Überprüfen und speichern",
    cancel: "Abbrechen",
    change: "Anmeldedaten ändern",
    connect: "Anmeldedaten eingeben",
    disconnect: "Konto vergessen",
    disconnectConfirm:
      "Möchten Sie Ihr eigenes Viva-Konto aus der Academy entfernen? Dadurch werden die Zugangsdaten in der Academy gelöscht, und neue Käufe werden wieder über Stripe abgewickelt. Das Konto selbst verbleibt bei Viva. Rückerstattungen, die Sie dort anschließend vornehmen, werden nicht mehr an die Academy weitergeleitet.",
  },
} satisfies Widen<typeof en>;

// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/adyen";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Adyen",
    about:
      "Die Plattform zahlt Ihren Anteil aus dem Marktplatz über Adyen auf Ihr Bankkonto. Eröffnen Sie Ihr Konto bei Adyen einmal: Academy legt es mit Ihren Verkäuferdaten an, und Sie vervollständigen es auf der Onboarding-Seite von Adyen, wo Adyen Ihre Organisation und ihr Bankkonto prüft.",
    aboutAgency:
      "Ihre Organisation verkauft selbst: Käufer zahlen über Adyen, Ihr Anteil geht direkt auf Ihr Guthabenkonto bei Adyen, und die Plattform behält ihre Provision; Auszahlungen gehen auf Ihr Bankkonto. Eröffnen Sie Ihr Konto bei Adyen einmal: Academy legt es mit Ihren Verkäuferdaten an, und Sie vervollständigen es auf der Onboarding-Seite von Adyen.",
    platformMissing: "Die Plattform hat Adyen noch nicht eingerichtet.",
    connected: "eröffnet",
    notConnected: "nicht eröffnet",
    sellerMissing: "Adyen braucht zuerst Ihre Verkäuferdaten: {fields}. Tragen Sie sie unter Verkäuferdaten ein.",
    start: "Konto bei Adyen eröffnen",
    continue: "Bei Adyen weitermachen",
    paymentsOn: "Nimmt Zahlungen an: ja",
    paymentsOff: "Nimmt Zahlungen an: noch nicht",
    payoutsOn: "Zahlt auf Ihr Bankkonto aus: ja",
    payoutsOff: "Zahlt auf Ihr Bankkonto aus: noch nicht",
    verification: "Prüfung: {status}",
    problems: "Adyen braucht noch: {problems}",
    ready: "Bereit: Zahlungen und Auszahlungen laufen über Adyen.",
    checked: "Bei Adyen geprüft am {date}",
    back: "Zurück von Adyen. Der Stand unten wird neu bei Adyen gelesen.",
    disconnect: "Konto vergessen",
    disconnectConfirm:
      "Ihr Adyen-Konto in Academy vergessen? Verkäufe und Auszahlungen über Adyen stoppen, bis es wieder eröffnet ist. Das Konto und sein Guthaben bleiben bei Adyen.",
  },
  own: {
    title: "Adyen (Ihr eigenes Konto)",
    about:
      "Verkaufen Sie mit Ihrem eigenen Adyen-Händlerkonto: Käufer bezahlen Sie direkt auf der Zahlungsseite von Adyen, die Plattform erhebt keine Gebühr, und die Academy stellt die Rechnungen in Ihrem Namen aus. Kurspakete, Abonnements und Zahlung per Rechnung werden bei Adyen nicht angeboten.",
    notConnected: "Nicht verbunden",
    notReady: "noch nicht bereit",
    ready: "bereit",
    test: "Adyen-Test",
    merchant: "Händlerkonto: {name}",
    key: "API-Schlüssel, der auf {hint} endet",
    checked: "Bei Adyen geprüft am {date}",
    webhookTitle: "Webhook in Ihrem Kundenbereich",
    webhookHow:
      "Erstellen Sie in Ihrem Adyen-Kundenbereich unter „Entwickler“ → „Webhooks“ einen Standard-Webhook mit dieser Adresse und den Ereignissen {events}. Generieren Sie dort den HMAC-Schlüssel und geben Sie ihn unten ein. Senden Sie anschließend eine Testbenachrichtigung von der Webhook-Seite aus.",
    webhookUrl: "Webhook-Adresse",
    webhookChecked: "Letzter signierter Webhook empfangen am {date}.",
    webhookWaiting:
      "Es ist noch kein signierter Webhook eingegangen. Solange dies nicht der Fall ist, können Sie nicht über Adyen verkaufen.",
    webhookRefresh: "Neu laden",
    klarna: "Klarna ist in meinem Adyen-Konto aktiviert",
    klarnaHint:
      "Aktivieren Sie zunächst Klarna bei Adyen. Käufer sehen diese Option dann auf der Zahlungsseite von Adyen.",
    credentialsHint:
      "Das Händlerkonto und den API-Schlüssel (eine API-Anmeldeinformation mit der Rolle „Checkout“) finden Sie in Ihrem Kundenbereich unter „Entwickler“ → „API-Anmeldeinformationen“. Diese werden verschlüsselt gespeichert und ausschließlich hier eingegeben.",
    merchantAccount: "Händlerkonto",
    apiKey: "API-Schlüssel",
    hmacKey: "HMAC-Schlüssel des Webhooks",
    useLive: "Dies ist ein Live-Konto",
    livePrefix: "Live-URL-Präfix",
    livePrefixHint:
      "Zu finden in Ihrem Kundenbereich unter „Entwickler“ → „API-URLs“, z. B. 1797a841fbb37ca7-IhrUnternehmen.",
    save: "Überprüfen und speichern",
    cancel: "Abbrechen",
    change: "Anmeldedaten ändern",
    connect: "Geben Sie Ihre Anmeldedaten ein",
    disconnect: "Konto vergessen",
    disconnectConfirm:
      "Möchten Sie Ihr eigenes Adyen-Konto aus der Academy entfernen? Dadurch werden die Anmeldedaten in der Academy gelöscht, und neue Käufe werden wieder über Stripe abgewickelt. Das Konto selbst verbleibt bei Adyen. Seine Webhooks werden nicht mehr akzeptiert, sodass Rückerstattungen, die Sie dort anschließend vornehmen, die Academy nicht mehr erreichen.",
  },
} satisfies Widen<typeof en>;

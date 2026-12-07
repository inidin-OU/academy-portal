// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/contact";
import type { Widen } from "../../types";

export default {
  links: {
    contact: "Kontakt",
    dataRequest: "Ihre Daten",
  },
  form: {
    name: "Ihr Name",
    email: "E-Mail-Adresse",
    optional: "optional",
    website: "Website",
    sending: "Wird gesendet …",
    rateLimit: "Zu viele Versuche. Bitte versuchen Sie es in einer Stunde noch einmal.",
    invalid: "Bitte prüfen Sie Ihre Angaben.",
    error: "Das hat nicht geklappt. Bitte versuchen Sie es gleich noch einmal.",
    privacyNotice: "Wir nutzen Ihre Angaben nur, um Ihnen zu antworten. Mehr in unserer {privacyLink}.",
    privacyLink: "Datenschutzerklärung",
  },
  contact: {
    badge: "Kontakt",
    title: "Schreiben Sie uns.",
    intro:
      "Haben Sie eine Frage zu {product}, wünschen Sie eine Demo für Ihre Organisation oder haben Sie ein anderes Anliegen? Wir lesen jede Nachricht und antworten per E-Mail.",
    topics: {
      general: "Allgemeine Frage",
      organisations: "{product} für meine Organisation",
      press: "Presse",
      other: "Etwas anderes",
    },
    message: "Ihre Nachricht",
    supportHint: "Angemeldet? Unter Hilfe können Sie ein Support-Ticket eröffnen und die Antworten dort verfolgen.",
    privacyHint: "Geht es um die Daten, die wir über Sie gespeichert haben? Nutzen Sie die {dataRequestLink}.",
    dataRequestLink: "Datenanfrage",
    response: "Wir antworten in der Regel innerhalb von zwei Werktagen.",
    successTitle: "Danke, Ihre Nachricht ist bei uns.",
    success: "Wir antworten Ihnen per E-Mail. Gleich erhalten Sie eine kurze Bestätigung.",
    direct: "Sie können uns auch direkt an {email} schreiben.",
  },
  dataRequest: {
    badge: "Ihre Daten",
    title: "Fragen Sie an, welche Daten wir über Sie haben.",
    intro:
      "Sie können erfahren, welche personenbezogenen Daten wir über Sie gespeichert haben, eine Kopie erhalten, sie berichtigen oder löschen lassen, ihre Nutzung einschränken oder ihr widersprechen. Wir antworten innerhalb eines Monats.",
    kind: "Was möchten Sie?",
    kinds: {
      access: "Erfahren, welche Daten Sie über mich haben",
      portability: "Eine Kopie meiner Daten in einem maschinenlesbaren Format",
      correction: "Falsche oder unvollständige Daten berichtigen",
      deletion: "Meine Daten löschen",
      restriction: "Die Nutzung meiner Daten einschränken",
      objection: "Der Nutzung meiner Daten widersprechen",
      optOut: "Meine Daten nicht verkaufen oder weitergeben",
      other: "Eine andere Frage zu meinen Daten",
    },
    details: "Einzelheiten {optional}",
    detailsHint: "Zum Beispiel der Zeitraum, die Organisation oder was berichtigt werden soll.",
    emailHint:
      "Nutzen Sie die Adresse, unter der Ihr Konto oder unser Schriftwechsel läuft. Dorthin senden wir einen Bestätigungslink.",
    submit: "Anfrage senden",
    successTitle: "Bitte bestätigen Sie Ihre Anfrage.",
    success:
      "Wir haben einen Link an {email} gesendet. Ihre Anfrage gilt, sobald Sie ihn öffnen. Der Link ist sieben Tage gültig.",
    successHint: "Keine E-Mail? Sehen Sie im Spam-Ordner nach. Bei einer vertippten Adresse kommt nichts an.",
    confirming: "Ihre Anfrage wird bestätigt …",
    confirmedTitle: "Danke, Ihre Anfrage ist bestätigt.",
    confirmed: "Wir antworten innerhalb eines Monats und senden Ihnen jetzt eine Bestätigung per E-Mail.",
    invalidLink: "Dieser Link ist ungültig oder abgelaufen. Bitte senden Sie die Anfrage noch einmal.",
    newRequest: "Neue Anfrage",
    accountHint:
      "Sie haben ein Konto? Melden Sie sich an und stellen Sie die Anfrage unter {accountLink}: ohne Bestätigungsmail, und Ihre Daten können Sie dort sofort herunterladen.",
    accountLink: "Mein Konto → Meine Daten",
  },
  account: {
    title: "Anfrage zu Ihren Daten",
    hint: "Fragen Sie an, welche Daten wir über Sie haben, oder bitten Sie um eine Kopie, eine Berichtigung oder Löschung. Wir antworten innerhalb eines Monats per E-Mail an {email}.",
    requestFor: "Anfrage für {name} ({email})",
    sent: "Ihre Anfrage ist bei uns (Nummer {id}). Wir antworten innerhalb eines Monats und haben Ihnen eine Bestätigung per E-Mail gesendet.",
    another: "Weitere Anfrage",
  },
  gpc: {
    detected:
      "Ihr Browser sendet Global Privacy Control. Wir beachten das: Wir werten es als Ihren Widerspruch gegen jeden Verkauf und jede Weitergabe Ihrer personenbezogenen Daten.",
    always:
      "Wir verkaufen keine personenbezogenen Daten, geben sie nicht zu Werbezwecken weiter und nutzen kein Tracking. „Global Privacy Control“ wird auf jeder Seite von {product} berücksichtigt.",
  },
} satisfies Widen<typeof en>;

// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/premium";
import type { Widen } from "../../types";

export default {
  title: "Pro",
  subtitle:
    "Die Academy ist kostenlos, ihre KI eingeschlossen. Pro ergänzt Funktionen, mit denen Sie besser organisiert und persönlicher lernen, gegen eine monatliche oder jährliche Gebühr.",
  what: "Pro für Lernende",
  activeBadge: "Pro aktiv",
  freeBadge: "Kostenlos",
  features: {
    planner: "Persönlicher Lernplaner mit Zielen, Wochenplan und Erinnerungen",
    ownDocuments: "Eigene Unterlagen im KI-Lernbegleiter",
    flashcards: "Karteikarten mit Wiederholung",
    insights: "Persönliche Lernauswertung über alle Ihre Organisationen",
    lab: "Labor: Webseiten mit Live-Vorschau und eigene Programme, mit Versionen aufbewahrt",
  },
  notEligible: "Sie lernen mit einer Organisation: Sie entscheidet, welche dieser Funktionen Sie bekommen.",
  manual: "Das Team der Plattform hat Ihnen Pro gegeben.",
  manualUntil: "Das Team der Plattform hat Ihnen Pro bis {date} gegeben.",
  yourPlan: "Ihr Pro: {price} {interval}",
  per: {
    month: "im Monat",
    year: "im Jahr",
  },
  plans: {
    month: "Monatlich",
    year: "Jährlich",
  },
  trialUntil: "Kostenlose Testphase bis {date}. Kündigen Sie nicht vorher, beginnt das Abo und wird abgerechnet.",
  renews: "Verlängert sich am {date}.",
  pastDue:
    "Die letzte Zahlung ist fehlgeschlagen. Stripe versucht es erneut; aktualisieren Sie Ihre Zahlungsart im Portal, damit Pro weiterläuft.",
  endsOn: "Gekündigt: Pro endet am {date}. Es wird nichts mehr abgebucht.",
  ended: "Ihr Abo ist beendet.",
  resume: "Pro behalten",
  cancel: "Kündigen",
  cancelConfirm: "Pro kündigen? Es bleibt bis {date} aktiv und endet dann; es wird nichts mehr abgebucht.",
  portal: "Rechnungen und Zahlungsart",
  cancelRule:
    "Monatlich: jederzeit bis zum letzten Tag vor der Verlängerung kündbar, zum Ende des bezahlten Monats. Jährlich: läuft ein Jahr, danach monatlich weiter und jeden Monat kündbar. Nach einer Verlängerung ist der neue Monat fällig.",
  unavailable: "Pro kann noch nicht gebucht werden. Bitte versuchen Sie es später noch einmal.",
  choose: "Wählen Sie Ihren Plan",
  trial: "{days} Tage kostenlos testen. Danach {price} {interval}, wenn Sie nicht in der Testphase kündigen.",
  noTrial: "Ihre kostenlose Testphase hatten Sie schon: Das Abo beginnt sofort.",
  accept:
    "Ich akzeptiere die <terms>Bedingungen für Pro</terms> und weiß, dass sich das Abo automatisch verlängert, bis ich es kündige.",
  startTrial: "Kostenlos testen",
  buy: "Pro buchen",
  stripe: "Sie bezahlen auf der sicheren Seite von Stripe; die Academy sieht Ihre Karte nie.",
  yearThen: "Läuft bis {date}, danach monatlich für {price}, jeden Monat kündbar. Kündigen können Sie bis {date}.",
  yearNote: "Erstes Jahr fest, danach monatlich für {price}, jeden Monat kündbar.",
  terminate: {
    cancelTitle: "Verträge hier kündigen",
    withdrawTitle: "Vertrag hier widerrufen",
    kinds: {
      cancel: "Kündigung",
      withdraw: "Widerruf",
    },
    cancelIntro:
      "Kündigen Sie Ihr Pro-Abo. Als Nächstes sehen Sie eine Bestätigungsseite; den Eingang bestätigen wir per E-Mail.",
    withdrawIntro:
      "Innerhalb von 14 Tagen nach der Buchung können Sie den Pro-Vertrag ohne Angabe von Gründen widerrufen. Pro endet sofort, und Sie bekommen zurück, was Sie bezahlt haben.",
    contract: "Vertrag",
    account: "Ihr Konto",
    ticket: "Etwas anderes, oder Sie wissen nicht, welcher Vertrag?",
    openTicket: "Ticket eröffnen",
    contractLabel: "Um welchen Vertrag geht es?",
    contracts: {
      premium: "Academy Pro",
      organisation: "Kauf bei einer Organisation: ein Kurs, ein Kursabo, ein Live-Termin oder Mentoring",
      academy: "Kurs auf Anfrage oder Punktepaket der Academy",
    },
    reference: "Welcher Vertrag genau (freiwillig)",
    referenceHint:
      "Die Organisation, der Kurs oder die Bestellnummer. Wir geben Ihre Erklärung an den Verkäufer des Vertrags weiter.",
    cancelIntroOther:
      "Kündigen Sie einen Vertrag. Als Nächstes sehen Sie eine Bestätigungsseite; den Eingang bestätigen wir per E-Mail.",
    withdrawIntroOther:
      "Innerhalb von 14 Tagen nach Vertragsschluss können Sie in der Regel ohne Angabe von Gründen widerrufen. Bei digitalen Inhalten, die Sie auf Ihren Wunsch sofort bekommen haben, kann das Widerrufsrecht erloschen sein. Wir geben Ihre Erklärung an den Verkäufer des Vertrags weiter.",
    type: "Art der Kündigung",
    ordinary: "Ordentliche Kündigung",
    extraordinary: "Außerordentliche Kündigung (aus wichtigem Grund)",
    when: "Die ordentliche Kündigung wirkt zum nächstmöglichen Zeitpunkt: zum Ende des bezahlten Zeitraums.",
    reasonRequired: "Grund der außerordentlichen Kündigung",
    reasonOptional: "Grund (freiwillig)",
    next: "Weiter",
    check: "Bitte prüfen Sie Ihre Erklärung",
    what: "Erklärung",
    who: "Name und E-Mail",
    whenLabel: "Zeitpunkt",
    next_possible: "zum nächstmöglichen Zeitpunkt",
    confirmCancel: "Jetzt kündigen",
    confirmWithdraw: "Widerruf bestätigen",
    back: "Zurück",
    other: "Sie können auch per E-Mail an {email} kündigen oder widerrufen.",
    withdrawalInfo: "Widerrufsbelehrung und Muster-Formular",
    received: "Eingegangen am",
    endsOn: "Pro endet am",
    endedOn: "Pro endete am",
    refund: "Erstattung",
    done: {
      cancelled: "Ihre Kündigung ist eingegangen",
      withdrawn: "Ihr Widerruf ist eingegangen",
      already_ended: "Ihre Erklärung ist eingegangen: Ihr Abo ist bereits beendet",
      not_found: "Ihre Erklärung ist eingegangen",
      late_withdrawal: "Ihr Widerruf ist eingegangen",
      received: "Ihre Erklärung ist eingegangen",
    },
    review: "Unser Team prüft ihn und meldet sich per E-Mail bei Ihnen.",
    mailed:
      "Diese Bestätigung haben wir an die E-Mail-Adresse Ihres Kontos gesendet. Sie können diese Seite auch speichern oder drucken.",
    receivedHint:
      "Gehört die Adresse zu einem Konto bei uns, haben wir die Bestätigung dorthin geschickt; sie nennt, wer Ihre Erklärung bearbeitet. Sie können diese Seite auch als Nachweis speichern oder drucken.",
    notFoundHint:
      "Für diese Adresse haben wir keinen aktiven Pro-Vertrag gefunden. Falls doch vorhanden, kontaktieren Sie bitte {email}. Sie können diese Seite als Nachweis speichern oder ausdrucken.",
    print: "Speichern oder drucken",
  },
  aiFree:
    "KI-Lernbegleiter, Übungsfragen und die Übersetzung von Community-Beiträgen sind für alle kostenlos, bis zu {count} KI-Anfragen am Tag.",
  reworking:
    "Pro wird gerade neu zusammengestellt: Funktionen, um besser organisiert und persönlicher zu lernen, etwa ein Lernplaner, eigene Unterlagen im Lernbegleiter, Karteikarten und eine persönliche Lernauswertung. Wir sagen Bescheid, wenn es losgeht.",
} satisfies Widen<typeof en>;

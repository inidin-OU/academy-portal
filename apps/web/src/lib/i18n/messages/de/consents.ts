// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/consents";
import type { Widen } from "../../types";

export default {
  texts: {
    keep_recordings:
      "Meine Aufnahmen von Sprechaufgaben in Sprachkursen 30 Tage lang speichern, damit ich sie erneut anhören kann. Die Aufnahmen sind mit meinem eigenen Schlüssel verschlüsselt: Nur ich kann sie abspielen; meine Lehrkräfte und meine Organisation hören sie nie. Ich kann diese Einwilligung jederzeit widerrufen; die gespeicherten Aufnahmen werden dann gelöscht.",
    photo_public:
      "Mein Profilfoto auf den öffentlichen Seiten von {organisation} anzeigen, zum Beispiel in meinem Trainerprofil und auf der Kursseite, wo es auch nicht angemeldete Personen sehen können. Ich kann diese Einwilligung jederzeit widerrufen; das Foto wird dann an eine neue private Adresse verschoben und auf den öffentlichen Seiten nicht mehr angezeigt.",
    trainer_listing:
      "Ich darf auf der öffentlichen Kursseite von {organisation} gezeigt werden, mit einer eigenen öffentlichen Profilseite: mein Name, meine Überschrift, meine Biografie und meine öffentlichen Kurse, dazu mein Foto, wenn ich es öffentlich gemacht habe. Alle im Internet können das sehen. Ich kann diese Einwilligung jederzeit widerrufen; der Eintrag und die Seite werden dann entfernt.",
    organisation_offers:
      "{organisation} darf mir per E-Mail Angebote zusenden, zum Beispiel Gutscheine und neue Kurse. E-Mails zu meinen Buchungen, Zahlungen und Terminen erhalte ich ohnehin. Ich kann diese Einwilligung jederzeit unter „Mein Konto“ → „Meine Daten“ oder über den Abmeldelink in jeder E-Mail widerrufen, ohne mich anzumelden.",
    course_recommendations:
      "Ich möchte per E-Mail hören, wenn mein Lernbegleiter Neuigkeiten für mich hat: neue Kurse, die zu meinen Lernwünschen passen, auch Kurse anderer Organisationen aus dem öffentlichen Katalog, und Erinnerungen an meinen Lernpfad. Höchstens eine E-Mail am Tag; sie sagt nur, dass es Neuigkeiten gibt, nicht welche. Ich kann diese Einwilligung jederzeit unter „Mein Konto“ → „Meine Daten“ oder über den Abmeldelink in jeder E-Mail widerrufen, ohne mich anzumelden.",
  },
  kinds: {
    keep_recordings: "Speichern meiner Sprechaufnahmen",
    photo_public: "Mein Foto auf öffentlichen Seiten",
    trainer_listing: "Mein Eintrag auf der öffentlichen Kursseite",
    organisation_offers: "Angebote per E-Mail",
    course_recommendations: "Nachrichten von meinem Lernbegleiter per E-Mail",
  },
  title: "Ihre Einwilligungen",
  hint: "Wozu Sie eingewilligt haben, im genauen Wortlaut. Sie können jede Einwilligung hier jederzeit widerrufen, so einfach, wie Sie sie erteilt haben.",
  given: "Erteilt am {date}",
  notGiven: "Nicht erteilt",
  give: "Zustimmen",
  withdraw: "Widerrufen",
  withdrawConfirm:
    "Möchten Sie diese Einwilligung widerrufen? Die damit verbundenen Berechtigungen werden sofort beendet.",
  suspended:
    "Deaktiviert am {date}: Sie haben diese Option gewählt, bevor Einwilligungen mit ihrem Wortlaut erfasst wurden, und der Wortlaut, dem Sie zugestimmt haben, ist nicht dokumentiert. Wenn Sie diese Option nutzen möchten, stimmen Sie bitte dem obigen Text zu.",
  confirmCurrent: "Mit diesem Text bestätigen",
  newVersion:
    "Der Text hat sich seit Ihrer Zustimmung geändert. Lesen Sie ihn durch und stimmen Sie erneut zu oder widerrufen Sie Ihre Zustimmung.",
  none: "Hier gibt es noch nichts, dem Sie zustimmen könnten.",
  foldMeta: "{given} erteilt · {open} nicht erteilt",
  history: "Verlauf Ihrer Einwilligungen",
  historyLine: "{kind}, {organisation}: erteilt am {given} ({via}), Textversion {version}",
  historyWithdrawn: "widerrufen am {date}",
  historyUnproven: "Deaktiviert am {date}, da der Wortlaut nicht dokumentiert war",
  historyUnsubscribed: "Abmeldung über den Link in einer E-Mail am {date}",
  via: {
    account: "in Ihrem Konto",
    booking: "bei einer Buchung",
    learning: "unter „Mein Lernen“",
    migration: "übernommen",
  },
  restriction: {
    title: "Die Verarbeitung Ihrer Daten einschränken",
    hint: "Nach Art. 18 DSGVO können Sie die Verarbeitung Ihrer Daten einschränken lassen, zum Beispiel solange ihre Richtigkeit geprüft wird. Wählen Sie, was die Einschränkung umfasst. Für diese Zwecke werden Ihre Daten aufbewahrt, aber darüber hinaus nicht verwendet, ohne Ausnahme, es sei denn, Ihre Organisation (oder bei einem Plattformkonto wir) trägt eine Ausnahme aus einem gesetzlich zulässigen Grund ein.",
    change: "Geltungsbereich ändern",
    notCovered:
      "Ihre Anmeldung, Ihr eigener Zugriff auf Ihre Daten und deren Download, das Löschen Ihres Kontos sowie Ihre Verträge, Zahlungen und Rechnungen sind hier nicht erfasst. Um diese einschränken zu lassen, senden Sie unten eine Datenanfrage.",
    purposesLabel: "Was die Einschränkung umfasst",
    purposes: {
      ai: {
        title: "KI-Verarbeitung",
        hint: "Keine KI arbeitet mit dem, was Sie schreiben, sagen oder abgeben, oder mit dem, was über Sie bekannt ist: der Lernbegleiter, Übungen, Einstufungstests, Rückmeldungen zu Ihrer Sprache, Diktieren und Vorlesen.",
      },
      evaluation: {
        title: "Bewertung und Profilerstellung Ihres Lernfortschritts",
        hint: "Keine Einschätzung, wie gut Sie Fähigkeiten beherrschen, kein adaptiver Lernpfad, keine Kursauswertungen, Einschätzungen oder Prognosen über Sie für Lehrkräfte, keine Empfehlungen, keine Aufzeichnung, welche Videos Sie ansehen, kein Pro-Bericht.",
      },
      reminders: {
        title: "Erinnerungen und Benachrichtigungen zu Ihren Lerndaten",
        hint: "Keine Erinnerungen an Pflichtschulungen (und keine an Ihre Vorgesetzten dazu), keine Erinnerungen oder Neuigkeiten vom Lernbegleiter, keine E-Mails von Automatisierungsregeln über Sie.",
      },
      coursework: {
        title: "Ihre Kursarbeiten",
        hint: "Ihr Fortschritt, Ihre Quizantworten, Ihre Abgaben und deren Bewertung sowie Abgaben im Lab und im Creative Space werden nicht verarbeitet, und es werden keine Sprechaufnahmen gespeichert. Solange dies eingeschränkt ist, können Sie keine Arbeiten abgeben.",
      },
      communications: {
        title: "Ihre Nachrichten",
        hint: "Sie senden keine Nachrichten oder Fragen an Lehrkräfte, und Sie erhalten keine E-Mails, die Sie über neue Nachrichten informieren. Nachrichten, die andere Ihnen senden, werden gespeichert.",
      },
    },
    ground: "Warum möchten Sie die Verarbeitung einschränken?",
    grounds: {
      accuracy:
        "Meine Daten sind fehlerhaft, und ich möchte, dass ihre Verarbeitung eingeschränkt wird, bis sie überprüft wurden",
      unlawful: "Die Verarbeitung ist unrechtmäßig, und ich möchte eine Einschränkung statt Löschung",
      legal_claims: "Ich brauche die Daten für einen Rechtsanspruch",
      objection: "Ich habe der Verarbeitung widersprochen, und die Entscheidung steht noch aus",
    },
    bases: {
      consent: "mit Ihrer Einwilligung",
      legal_claims: "zur Geltendmachung von Rechtsansprüchen",
      protection_of_others: "zum Schutz der Rechte einer anderen Person",
      public_interest: "aus einem wichtigen öffentlichen Interesse",
    },
    restrict: "Verarbeitung einschränken",
    confirm:
      "Die Verarbeitung Ihrer Daten für das Gewählte einschränken? Sie gilt sofort, vorläufig, und Ihre Organisationen werden gebeten, sie zu prüfen.",
    since: "Vorläufig eingeschränkt seit {date}. Grund: {ground}",
    reviewOrganisation: "Ihre Organisation prüft den Antrag: {organisations}.",
    reviewPlatform: "Wir prüfen Ihren Antrag.",
    exceptions: "Ausnahmen",
    exceptionLine: "{who} hat am {date} eine Ausnahme für „{purpose}“ eingetragen ({basis}). Begründung:",
    liftAnnounced:
      "{who} hebt die Einschränkung am {date} auf, soweit es Ihre Daten verarbeitet. Wenn Sie nicht einverstanden sind, teilen Sie es vorher mit. Begründung:",
    liftedBy:
      "{who} hat die Einschränkung am {date} aufgehoben, soweit es Ihre Daten verarbeitet. Sie können hier erneut eine Einschränkung beantragen. Begründung:",
    save: "Umfang speichern",
    lift: "Einschränkung aufheben",
    liftConfirm:
      "Die Einschränkung aufheben? Ihre Daten werden dann wieder wie zuvor verarbeitet, und Ihre Organisationen werden informiert.",
    told: "Wenn Sie die Verarbeitung einschränken, die Einschränkung ändern oder aufheben, werden Ihre Organisationen benachrichtigt. Nichts endet allein durch Zeitablauf: Nur Sie heben sie auf, oder die prüfende Stelle, nachdem sie Sie vorher informiert hat.",
  },
  profiling: {
    title: "Profiling widersprechen",
    hint: "Sie können dem Profiling widersprechen. Für Ihr eigenes Lernen auf der Plattform bietet die Academy das freiwillig an; wo Ihre Organisation Ihr Lernen auf Grundlage ihrer berechtigten Interessen auswertet, ist es Ihr Recht nach Art. 21 DSGVO. Die Academy speichert dann keine Einschätzung mehr, wie gut Sie Fähigkeiten beherrschen, zeigt Ihnen jeden Kurs in seiner eigenen Reihenfolge statt eines adaptiven Lernpfads, lässt Sie in den Kursanalysen Ihrer Lehrkräfte weg und gibt keine Empfehlungen oder Erinnerungen aus dem, was Sie tun. Sonst ändert sich für Sie nichts.",
    object: "Profiling widersprechen",
    since: "Sie haben am {date} Widerspruch eingelegt.",
    resume: "Widerspruch widerrufen",
  },
  recipients: {
    title: "Wer hat Ihre Daten erhalten?",
    hint: "Wenn Ihre Daten berichtigt, gelöscht oder eingeschränkt werden, werden diese Empfänger darüber informiert (Art. 19 DSGVO), soweit dies der Academy möglich ist.",
    foldCount: "{count, plural, =0 {Keine Empfänger} other {# Empfänger} one {# Empfänger}}",
    foldNotices:
      "{count, plural, =0 {keine Benachrichtigung gesendet} one {# Benachrichtigung gesendet} other {# Benachrichtigungen gesendet}}",
    kinds: {
      organisation: "{organisation}",
      automation: "Automatisierte Prozesse von {organisation}",
      hr_system: "HR-System von {organisation}",
      chat: "{name} von {organisation}",
      calendar: "Ihr Kalenderabonnement bei {organisation}",
      ai_service: "KI-Dienst: {name}",
    },
    organisation: {
      member: "Sie sind Mitglied.",
      learner: "Sie lernen dort.",
    },
    ai: {
      platform: "Für die KI der Plattform.",
      organisation: "Für die KI Ihrer Organisation.",
    },
    automations:
      "{count, plural, one {# Automatisierung empfängt Ereignisse zu Personen.} other {# Automatisierungen empfangen Ereignisse zu Personen.}}",
    notified: {
      notice: "Per Mitteilung an die Administratoren informiert",
      event: "Automatisch informiert",
      not_automatic: "Nicht automatisch informiert",
    },
    notAutomaticHint:
      "Die Academy kann die Systeme Ihrer Organisation oder Ihren Kalender nicht direkt informieren: Die Benachrichtigung an Ihre Organisation fordert diese dazu auf. Die KI-Dienste speichern gemäß ihren Nutzungsbedingungen nichts über die Beantwortung hinaus.",
    none: "Bislang niemand.",
    notices: "Benachrichtigungen gesendet",
    changes: {
      rectified: "Berichtigung",
      erased: "Löschung",
      restricted: "Einschränkung",
      restriction_lifted: "Einschränkung aufgehoben",
    },
    noticeLine: "{change}: {organisation}, {date}",
    platform: "das Plattform-Team",
  },
} satisfies Widen<typeof en>;

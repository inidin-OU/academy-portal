/** The mail texts in de, part 2 of 2 (the parts in the order the language lists them). */
import type { Lang } from "./types.js";

/** German subjects, messages and action labels for training, plan administration and account events. */
export const DE_2 = {
  training_assigned: {
    subject: (v) => `Pflichtschulung: ${v.topic ?? ""} bis ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} hat Ihnen die Schulung „${v.topic ?? ""}“ vorgegeben. Bitte schließen Sie sie bis ${v.when ?? ""} ab.`,
    button: "Schulung starten",
    expiry: "Wir erinnern Sie vor Ablauf der Frist.",
    ignore: "Sie erhalten diese E-Mail, weil Sie in einem Team Ihrer Organisation sind, das diese Schulung vorgibt.",
  },
  training_suggested: {
    subject: (v) => `Empfohlene Schulung: ${v.topic ?? ""}`,
    intro: (v) => `${v.organisation} empfiehlt Ihnen die Schulung „${v.topic ?? ""}“. Sie ist freiwillig.`,
    button: "Schulung öffnen",
    expiry: "Zu freiwilligen Schulungen folgen keine Erinnerungen.",
    ignore: "Sie erhalten diese E-Mail, weil Sie in einem Team Ihrer Organisation sind.",
  },
  training_due: {
    subject: (v) => `Erinnerung: ${v.topic ?? ""} ist am ${v.when ?? ""} fällig`,
    intro: (v) =>
      `Ihre Pflichtschulung „${v.topic ?? ""}“ bei ${v.organisation} ist am ${v.when ?? ""} fällig. Bitte schließen Sie sie rechtzeitig ab.`,
    button: "Schulung fortsetzen",
    expiry: "Sobald Sie den Kurs abgeschlossen haben, hören die Erinnerungen auf.",
    ignore: "Sie erhalten diese E-Mail, weil Ihre Organisation diese Schulung vorgibt.",
  },
  training_overdue: {
    subject: (v) => `Überfällig: ${v.topic ?? ""}`,
    intro: (v) =>
      `Ihre Pflichtschulung „${v.topic ?? ""}“ bei ${v.organisation} war am ${v.when ?? ""} fällig. Bitte schließen Sie sie so bald wie möglich ab.`,
    button: "Schulung abschließen",
    expiry: "Diese Erinnerung kommt wöchentlich, bis die Schulung erledigt ist.",
    ignore: "Sie erhalten diese E-Mail, weil Ihre Organisation diese Schulung vorgibt.",
  },
  compliance_digest: {
    subject: (v) => `${v.organisation}: ${v.topic ?? "0"} Pflichtschulungen überfällig`,
    intro: (v) =>
      `In ${v.organisation} sind ${v.topic ?? "0"} Pflichtschulungen überfällig. Die Übersicht zeigt, wer welche Schulung noch machen muss.`,
    button: "Übersicht öffnen",
    expiry: "Diese Übersicht kommt montags, solange Schulungen überfällig sind.",
    ignore: "Sie erhalten sie als Administrator der Organisation.",
  },
  premium_started: {
    subject: (v) => `${v.organisation}: Ihr Pro-Abo`,
    intro: () =>
      `vielen Dank für Ihre Buchung von Pro. Hier ist Ihre Vertragsbestätigung mit allem, was Sie gebucht haben; bewahren Sie diese E-Mail auf.`,
    button: "Pro öffnen",
    expiry: "Kündigen können Sie jederzeit unter „Mein Konto“ → „Verträge“; wie, steht in den Bedingungen.",
    ignore: "Wenn Sie Pro nicht gebucht haben, widerrufen Sie über den Link oben oder antworten Sie uns.",
  },
  premium_trial_ending: {
    subject: (v) => `${v.organisation}: Ihre kostenlose Pro-Testphase endet am ${v.when ?? ""}`,
    intro: (v) =>
      `Ihre kostenlose Testphase von Pro endet am ${v.when ?? ""}. Danach kostet Pro ${v.topic ?? ""}. Wenn Sie nicht weitermachen möchten, kündigen Sie vorher; dann wird nichts abgebucht.`,
    button: "Pro öffnen",
    expiry: "Kündigen Sie unter „Mein Konto“ → „Verträge“; wie, steht in den Bedingungen.",
    ignore: "Sie erhalten diese E-Mail, weil Ihre Testphase endet.",
  },
  premium_year_ending: {
    subject: (v) => `${v.organisation}: Ihr erstes Pro-Jahr endet am ${v.when ?? ""}`,
    intro: (v) =>
      `Ihr erstes Pro-Jahr endet am ${v.when ?? ""}. Danach läuft Pro monatlich für ${v.topic ?? ""} weiter, jederzeit zum Monatsende kündbar. Wenn Sie nicht weitermachen möchten, kündigen Sie bis zum ${v.when ?? ""}.`,
    button: "Pro öffnen",
    expiry: "Kündigen Sie unter „Mein Konto“ → „Verträge“; wie, steht in den Bedingungen.",
    ignore: "Sie erhalten diese E-Mail, weil das erste Jahr Ihres Jahresabos endet.",
  },
  premium_cancelled: {
    subject: (v) => `${v.organisation}: Ihre Kündigung von Pro`,
    intro: (v) =>
      `wir haben Ihre Kündigung von Pro am ${v.when ?? ""} erhalten. Pro endet am ${v.topic ?? ""}; danach wird nichts mehr abgebucht. Bis dahin können Sie alles nutzen und die Kündigung auf Ihrer Pro-Seite zurücknehmen.`,
    button: "Pro öffnen",
    expiry: "Bewahren Sie diese E-Mail als Bestätigung Ihrer Kündigung auf.",
    ignore:
      "Wenn Sie nicht gekündigt haben, nehmen Sie die Kündigung auf Ihrer Pro-Seite zurück oder antworten Sie uns.",
  },
  premium_withdrawn: {
    subject: (v) => `${v.organisation}: Ihr Widerruf von Pro`,
    intro: (v) =>
      `wir haben Ihren Widerruf des Pro-Vertrags am ${v.when ?? ""} erhalten. Ihr Abo ist beendet.${v.topic ? ` ${v.topic} erstatten wir innerhalb von 14 Tagen auf Ihr Zahlungsmittel.` : " Es wurde nichts abgebucht."}`,
    button: "Pro öffnen",
    expiry: "Bewahren Sie diese E-Mail als Bestätigung Ihres Widerrufs auf.",
    ignore: "Wenn Sie nicht widerrufen haben, antworten Sie auf diese E-Mail.",
  },
  premium_review: {
    subject: (v) => `${v.organisation}: Ihre Erklärung zu Pro ist eingegangen`,
    intro: (v) =>
      `wir haben Ihre Erklärung zu Ihrem Pro-Vertrag am ${v.when ?? ""} erhalten. ${v.topic ?? ""} Unser Team prüft sie und meldet sich bei Ihnen.`,
    button: "Pro öffnen",
    expiry: "Bewahren Sie diese E-Mail als Eingangsbestätigung auf.",
    ignore: "Wenn Sie das nicht gesendet haben, antworten Sie auf diese E-Mail.",
  },
  declaration_received: {
    subject: (v) => `${v.organisation}: Ihre Erklärung ist eingegangen`,
    intro: (v) => `Ihre Erklärung zu Ihrem Vertrag ist am ${v.when ?? ""} eingegangen. ${v.topic ?? ""}`,
    button: "Käufe öffnen",
    expiry: "Bewahren Sie diese E-Mail als Eingangsbestätigung auf.",
    ignore: "Wenn Sie das nicht gesendet haben, antworten Sie auf diese E-Mail.",
  },
  marketplace_seller_missing: {
    subject: (v) => `${v.organisation}: Eine Marktplatz-Auszahlung wartet auf Ihre Verkäuferdaten`,
    intro: (v) =>
      `${v.organisation} hat Geld aus Verkäufen über den Marktplatz der Plattform, aber die Auszahlung wartet: Die Verkäuferdaten, die die Plattform braucht, sind noch nicht vollständig (oder Self-Billing ist nicht zugestimmt). Ergänzen Sie sie unter Verkäufe & Zahlungen; der nächste Auszahlungslauf nimmt die Auszahlung dann mit.`,
    button: "Verkäuferdaten öffnen",
    expiry: "Sie erhalten diese Mail, wenn ein Auszahlungslauf Ihre Organisation aus diesem Grund auslässt.",
    ignore: "Sie erhalten sie als Administrator der Organisation.",
  },
  plan_change_blocked: {
    subject: (v) => `${v.organisation} — Vorgemerkter Tarifwechsel zurückgenommen`,
    intro: (v) =>
      `Das Zusatzmodul ${v.topic ?? ""} benötigt weiterhin Ihren aktuellen Tarif. Der Wechsel zum ${v.when ?? ""} und die damit verbundenen Kündigungen wurden zurückgenommen.`,
    button: "Tarif und Zusatzmodule prüfen",
    expiry:
      "Wählen Sie einen anderen Termin oder kündigen Sie das Zusatzmodul, bevor Sie den Wechsel erneut vormerken.",
    ignore: "Sie erhalten diese Nachricht als Administratorin oder Administrator der Organisation.",
  },
  plan_usage: {
    subject: (v) => `${v.organisation}: ${v.count ?? 0} % eines Kontingents erreicht`,
    intro: (v) =>
      `${v.organisation} hat in diesem Monat ${v.count ?? 0} % des Kontingents „${v.topic ?? ""}“ seines Plans erreicht (${v.when ?? ""}). ${(v.count ?? 0) >= 100 ? "Das Lernen geht weiter; neue Dateien, Räume oder Live-Teilnehmende über dem Kontingent werden abgelehnt, bis Sie den Plan erweitern oder Platz schaffen." : "Noch ändert sich nichts; ab 100 % werden neue Dateien, Räume oder Live-Teilnehmende über dem Kontingent abgelehnt."}`,
    button: "Plan und Nutzung öffnen",
    expiry: "Diese Nachricht kommt je Monat und Kontingent einmal bei 80 % und einmal bei 100 %.",
    ignore: "Sie erhalten sie als Administrator der Organisation.",
  },
  beta_plan_ending: {
    subject: (v) =>
      v.count !== undefined
        ? `${v.organisation}: Ihr Beta-Plan endet in ${v.count} Tagen`
        : `${v.organisation}: Ihr Beta-Plan endet am ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} testet ${v.topic ?? ""} in unserer geschlossenen Beta. Die Beta endet am ${v.when ?? ""}. Bis dahin können Sie unter „Plan“ Ihren eigenen Plan wählen, gern auch einen kleineren: Er ersetzt den Beta-Plan sofort. Ohne eigenen Plan läuft ${v.organisation} danach mit Free weiter; nichts geht verloren, und Sie können jederzeit einen Plan buchen.`,
    button: "Plan wählen",
    expiry:
      "Diese Nachricht kommt, wenn das Ende der Beta festgelegt oder verschoben wird, und noch einmal eine Woche vorher.",
    ignore: "Sie erhalten sie, weil Sie die Finanzen Ihrer Organisation verwalten.",
  },
  pro_monthly: {
    subject: (v) => `${v.organisation}: Ihr Lernmonat`,
    intro: () => `hier ist Ihr Lernen auf einen Blick:`,
    button: "Meine Lernauswertung öffnen",
    expiry: "Sie erhalten diese Nachricht einmal im Monat, weil Sie den Monatsbericht eingeschaltet haben.",
    ignore: "Abschalten können Sie ihn unter Meine Lernauswertung.",
  },
  account_deletion_scheduled: {
    subject: (v) => `Ihr Konto bei ${v.organisation} wird gelöscht`,
    intro: (v) =>
      `Wie gewünscht ist Ihr Konto bei ${v.organisation} jetzt deaktiviert: Sie sind überall abgemeldet und können sich nicht anmelden. Am ${v.when ?? ""} wird es mit allen Inhalten endgültig gelöscht.`,
    button: "Konto behalten",
    expiry:
      "Bis dahin nimmt dieser Link die Löschung einmal zurück. Danach lässt sich das Konto nicht wiederherstellen.",
    ignore: "Wenn Sie die Löschung nicht veranlasst haben, öffnen Sie den Link und ändern Sie Ihr Passwort.",
  },
  account_deleted: {
    subject: (v) => `Ihr Konto bei ${v.organisation} wurde gelöscht`,
    intro: (v) =>
      `Wie gewünscht wurden Ihr Konto bei ${v.organisation} und alle Inhalte darin gelöscht. Nachweise, die Ihre Organisationen aufbewahren müssen, etwa erledigte Pflichtschulungen, bleiben ohne Ihren Namen erhalten.`,
    button: "Zur Website",
    expiry: "Sie können jederzeit ein neues Konto anlegen.",
    ignore: "Wenn Sie Ihr Konto nicht gelöscht haben, melden Sie sich bitte sofort bei uns.",
  },
  account_inactive: {
    subject: (v) => `Ihr Konto bei ${v.organisation} wird am ${v.when ?? ""} gelöscht`,
    intro: (v) =>
      `In Ihrem Konto bei ${v.organisation} hat sich seit fast zwei Jahren niemand angemeldet. Kostenlose Konten, die 24 Monate nicht genutzt werden, löschen wir mit allen Inhalten. Wenn Sie sich nicht anmelden, löschen wir Ihr Konto am ${v.when ?? ""}.`,
    button: "Anmelden und Konto behalten",
    expiry:
      "Einmal anmelden genügt: Die 24 Monate beginnen dann neu. Unterlagen, die wir gesetzlich aufbewahren müssen, etwa Rechnungen, bleiben für diese Zeit erhalten.",
    ignore: "Wenn Sie das Konto nicht mehr brauchen, müssen Sie nichts tun.",
  },
  account_inactive_erased: {
    subject: (v) => `Ihr Konto bei ${v.organisation} wurde gelöscht`,
    intro: (v) =>
      `In Ihrem Konto bei ${v.organisation} hat sich 24 Monate lang niemand angemeldet. Wie vor 30 Tagen angekündigt, haben wir es mit allen Inhalten gelöscht. Nachweise, die Ihre Organisationen aufbewahren müssen, etwa erledigte Pflichtschulungen, bleiben ohne Ihren Namen erhalten.`,
    button: "Zur Website",
    expiry:
      "Sie können jederzeit ein neues Konto anlegen. Rechnungen, die wir gesetzlich aufbewahren müssen, bleiben für diese Zeit erhalten.",
    ignore: "Sie erhalten diese E-Mail, weil das Konto mit dieser Adresse angelegt war.",
  },
  passkey_added: {
    subject: (v) => `Neuer Passkey für Ihr Konto bei ${v.organisation}`,
    intro: (v) =>
      `Für Ihr Konto bei ${v.organisation} wurde soeben ein neuer Passkey eingerichtet: „${v.topic ?? ""}“. Damit melden Sie sich auf diesem Gerät mit Fingerabdruck, Gesicht oder Geräte-PIN an.`,
    button: "Passkeys ansehen",
    expiry: "Ihre anderen Passkeys gelten weiter.",
    ignore:
      "Waren Sie das nicht? Entfernen Sie den Passkey sofort unter Mein Konto → Sicherheit und ändern Sie Ihr Passwort.",
  },
  device_paired: {
    subject: (v) => `Neues Gerät mit Ihrem Konto bei ${v.organisation} verbunden`,
    intro: (v) =>
      `Die App Learning Companion auf „${v.topic ?? ""}“ wurde soeben mit Ihrem Konto bei ${v.organisation} verbunden. Sie kann jetzt auf diesem Gerät Ihre Kurse, Nachrichten und Termine zeigen.`,
    button: "Geräte ansehen",
    expiry: "Ihre anderen Geräte bleiben verbunden.",
    ignore: "Waren Sie das nicht? Trennen Sie das Gerät sofort unter Mein Konto → Geräte und ändern Sie Ihr Passwort.",
  },
  email_change_confirm: {
    subject: (v) => `Bestätigen Sie Ihre neue E-Mail-Adresse bei ${v.organisation}`,
    intro: (v) =>
      `Sie möchten sich bei ${v.organisation} künftig mit ${v.topic ?? "dieser Adresse"} anmelden. Bestätigen Sie das mit der Schaltfläche unten, während Sie in Ihrem Konto angemeldet sind. Bis dahin bleibt Ihre bisherige Adresse bestehen.`,
    button: "Adresse bestätigen",
    expiry:
      "Der Link gilt einmal, 24 Stunden lang und nur, solange Sie in dem Konto angemeldet sind, das die Änderung angefordert hat.",
    ignore: "Wenn Sie das nicht angefordert haben, ignorieren Sie diese E-Mail: Es ändert sich nichts.",
  },
  email_change_taken: {
    subject: (v) => `Jemand wollte diese E-Mail-Adresse bei ${v.organisation} verwenden`,
    intro: (v) =>
      `Jemand, der in einem Konto bei ${v.organisation} angemeldet ist, möchte sich künftig mit dieser Adresse anmelden. Für diese Adresse gibt es bei ${v.organisation} bereits ein Konto, deshalb wurde nichts geändert.`,
    button: "Anmelden",
    expiry:
      "Wenn Sie das waren: Melden Sie sich mit dieser Adresse an, oder löschen Sie zuerst das andere Konto und fragen Sie erneut.",
    ignore: "Wenn Sie das nicht waren, müssen Sie nichts tun; Ihr Konto bleibt, wie es ist.",
  },
  email_change_notice: {
    subject: (v) => `Die E-Mail-Adresse Ihres Kontos bei ${v.organisation} wurde geändert`,
    intro: (v) =>
      `Die Adresse, mit der Sie sich bei ${v.organisation} anmelden, wurde soeben in ${v.topic ?? ""} geändert; bestätigt wurde das von der neuen Adresse aus. Wenn Sie das nicht waren, antworten Sie sofort auf diese E-Mail oder schreiben Sie uns${v.inviter ? ` an ${v.inviter}` : ""}: Wir prüfen, dass Sie es sind, und stellen Ihre Adresse wieder her.`,
    button: "Uns schreiben",
    expiry:
      "Sie wurden auf Ihren Geräten abgemeldet. Ab jetzt melden Sie sich mit der neuen Adresse an; an diese Adresse gehen keine E-Mails zum Konto mehr.",
    ignore: "Wenn Sie das waren, müssen Sie nichts weiter tun.",
  },
  email_changed: {
    subject: (v) => `Ihre E-Mail-Adresse bei ${v.organisation} wurde geändert`,
    intro: (v) =>
      `${v.inviter ?? "Eine Administratorin oder ein Administrator"} hat die E-Mail-Adresse geändert, mit der Sie sich bei ${v.organisation} anmelden. Sie lautet jetzt ${v.topic ?? ""}; Ihr Passwort bleibt gleich.`,
    button: "Anmelden",
    expiry: "Auf Ihren Geräten wurden Sie abgemeldet.",
    ignore: "Wenn Sie das nicht erwartet haben, wenden Sie sich sofort an die Administration Ihrer Organisation.",
  },
  voucher: {
    subject: (v) => `Ein Gutschein von ${v.organisation}`,
    intro: (v) =>
      `${v.organisation} schenkt Ihnen einen Gutschein für Ihre nächste Buchung. Ihr Code: ${v.topic ?? ""}${v.when ? ` (gültig bis ${v.when})` : ""}. Geben Sie ihn bei der Buchung ein; Sie finden ihn auch unter Mein Lernen.`,
    button: "Zu den Angeboten",
    expiry: "Der Gutschein gilt nur für Sie.",
    ignore:
      "Sie erhalten diese E-Mail, weil Sie Nachrichten dieser Organisation zugestimmt haben. Widerrufen können Sie das unter Mein Lernen.",
  },
  platform_invite: {
    subject: (v) => `Einladung ins Team von ${v.organisation}`,
    intro: (v) =>
      `${v.inviter ?? "Ein Administrator"} hat Sie in das Team aufgenommen, das ${v.organisation} betreibt${v.topic ? `, als ${v.topic}` : ""}. Wählen Sie ein Passwort, um sich anzumelden.`,
    button: "Passwort wählen",
    expiry: "Der Link funktioniert einmal und ist 24 Stunden gültig.",
    ignore: "Wenn Sie das nicht erwartet haben, können Sie diese E-Mail ignorieren: Ohne den Link passiert nichts.",
  },
  course_sources_changed: {
    subject: (v) => `Quellen von „${v.topic ?? ""}“ haben sich geändert`,
    intro: (v) =>
      `Dokumente, aus denen Lektionen von „${v.topic ?? ""}“ bei ${v.organisation} erstellt wurden, haben sich geändert oder wurden entfernt (${v.count ?? 1} ${v.count === 1 ? "Lektion" : "Lektionen"}). Prüfen Sie sie, lassen Sie sie neu entwerfen oder bestätigen Sie, dass sie noch aktuell sind.`,
    button: "Kurs prüfen",
    expiry: "Der Hinweis schließt sich, sobald jede markierte Lektion aktualisiert oder bestätigt ist.",
    ignore: "Sie erhalten diese E-Mail, weil Sie diesen Kurs betreuen.",
  },
  knowledge_upload_decided: {
    subject: (v) =>
      v.when === "approved"
        ? `Ihr Upload „${v.topic ?? ""}“ wurde freigegeben`
        : v.when === "rejected"
          ? `Ihr Upload „${v.topic ?? ""}“ wurde nicht freigegeben`
          : `Ihr Upload „${v.topic ?? ""}“ wurde gelöscht`,
    intro: (v) =>
      v.when === "approved"
        ? `Die Administration von ${v.organisation} hat Ihren Upload „${v.topic ?? ""}“ freigegeben. Er gehört jetzt zum Wissen der Organisation.`
        : v.when === "rejected"
          ? `Die Administration von ${v.organisation} hat Ihren Upload „${v.topic ?? ""}“ nicht freigegeben. Was daraus gelesen wurde, ist gelöscht.`
          : `Bei ${v.organisation} hat innerhalb von 30 Tagen niemand über Ihren Upload „${v.topic ?? ""}“ entschieden. Was daraus gelesen wurde, ist deshalb gelöscht. Sie können die Datei erneut hochladen.`,
    button: "Ihre Uploads ansehen",
    expiry: "Die Datei selbst wurde gleich nach dem Einlesen gelöscht.",
    ignore: "Sie erhalten diese E-Mail, weil Sie diese Datei hochgeladen haben.",
  },
  knowledge_uploads_waiting: {
    subject: () => "Uploads warten auf Ihre Entscheidung",
    intro: (v) =>
      `${v.count ?? 1} ${v.count === 1 ? "Datei, die Trainer" : "Dateien, die Trainer"} bei ${v.organisation} hochgeladen haben, ${v.count === 1 ? "wartet" : "warten"} auf die Administration. Bis jemand entscheidet, werden sie nicht genutzt; nach 30 Tagen werden sie gelöscht.`,
    button: "Über die Uploads entscheiden",
    expiry: "Sie erhalten diese E-Mail höchstens einmal am Tag, solange Uploads warten.",
    ignore: "Sie erhalten diese E-Mail, weil Sie diese Organisation verwalten.",
  },
  lms_guests_erasure: {
    subject: (v) => `${v.organisation}: Personen aus Ihrer Lernplattform werden gelöscht`,
    intro: (v) =>
      `Seit heute sind Personen, die einen Kurs von ${v.organisation} aus einer Lernplattform (cmi5, LTI) öffnen, nur noch Gäste dieses Kurses und werden danach gelöscht. Die ${v.count ?? ""} Personen, die Ihre Lernplattformen früher in der Academy angelegt haben, werden mit ihrem Fortschritt am ${v.when ?? ""} gelöscht. Ihre Ergebnisse bleiben in Ihrer Lernplattform.`,
    button: "Academy öffnen",
    expiry: "Sie müssen nichts tun. Wer seinen Fortschritt behalten möchte, kann ein eigenes Academy-Konto anlegen.",
    ignore: "Sie erhalten diese E-Mail, weil Sie Ihre Organisation in der Academy verwalten.",
  },
  lms_link_request: {
    subject: (v) => `${v.organisation}: externe Anfrage – sind Sie das?`,
    intro: (v) =>
      `Jemand hat den Kurs „${v.topic ?? ""}“ von ${v.organisation} aus einer Lernplattform mit der Kennung geöffnet, die Sie mit Ihrem Academy-Konto verknüpft haben. Nur wenn Sie es waren, bestätigen Sie es innerhalb von fünf Minuten in der Academy; dann öffnet sich der Kurs mit Ihrem eigenen Fortschritt. Waren Sie es nicht, wählen Sie „Nein“: die Verknüpfung wird gesperrt.`,
    button: "In der Academy antworten",
    expiry: "Ohne Antwort öffnet sich der Kurs als Gast.",
    ignore: "Sie erhalten diese E-Mail, weil Sie eine Lernplattform mit Ihrem Academy-Konto verknüpft haben.",
  },
  submission_graded: {
    subject: (v) =>
      v.when === "passed"
        ? `Ihre Abgabe „${v.topic ?? ""}“ ist bestanden`
        : v.when === "failed"
          ? `Ihre Abgabe „${v.topic ?? ""}“ ist nicht bestanden`
          : `Ihre Abgabe „${v.topic ?? ""}“ wurde zurückgegeben`,
    intro: (v) =>
      v.when === "passed"
        ? `Eine Trainerin oder ein Trainer von ${v.organisation} hat Ihre Abgabe zu „${v.topic ?? ""}“ bewertet: bestanden.`
        : v.when === "failed"
          ? `Eine Trainerin oder ein Trainer von ${v.organisation} hat Ihre Abgabe zu „${v.topic ?? ""}“ bewertet: nicht bestanden. Sie können sie in der Lektion erneut abgeben.`
          : `Eine Trainerin oder ein Trainer von ${v.organisation} hat Ihre Abgabe zu „${v.topic ?? ""}“ zurückgegeben und bittet um Änderungen. Sie können sie in der Lektion erneut abgeben.`,
    button: "Lektion öffnen",
    expiry: "Die Rückmeldung finden Sie in der Lektion, nicht in dieser E-Mail.",
    ignore: "Sie können diese E-Mails unter Mein Konto → Benachrichtigungen & Kalender abschalten.",
  },
  cancelled: {
    subject: (v) => `Abgesagt: ${v.topic ?? ""}`,
    intro: (v) => `„${v.topic ?? ""}“ bei ${v.organisation} am ${v.when ?? ""} wurde abgesagt.`,
    button: "Zu den Terminen",
    expiry: "Falls Sie bezahlt haben, erstattet die Organisation die Zahlung.",
    ignore: "Sie erhalten diese E-Mail, weil Sie angemeldet waren.",
  },
  organisation_confirm: {
    subject: (v) => `Bestätigen Sie Ihre E-Mail-Adresse, um ${v.organisation} einzurichten`,
    intro: (v) =>
      `Sie möchten ${v.organisation} in der Academy einrichten. Bestätigen Sie Ihre E-Mail-Adresse: Erst dann entstehen die Organisation, Ihr Administratorkonto und Ihre Anmeldung.`,
    button: "Bestätigen und Organisation einrichten",
    expiry: "Der Link funktioniert einmal und läuft nach 24 Stunden ab. Ohne ihn wird nichts eingerichtet.",
    ignore: "Wenn Sie das nicht angefordert haben, können Sie diese E-Mail ignorieren: Ohne den Link geschieht nichts.",
  },
  welcome: {
    subject: (v) => `Bestätigen Sie Ihre E-Mail-Adresse für ${v.organisation}`,
    intro: (v) =>
      `Willkommen bei ${v.organisation}! Bestätigen Sie Ihre E-Mail-Adresse und wählen Sie ein Passwort, dann können Sie Kurse finden und loslegen.`,
    button: "Bestätigen und Passwort wählen",
    expiry: "Der Link funktioniert einmal und ist 24 Stunden gültig.",
    ignore: "Wenn Sie sich nicht registriert haben, ignorieren Sie diese E-Mail: Ohne den Link passiert nichts.",
  },
} satisfies Partial<Lang>;

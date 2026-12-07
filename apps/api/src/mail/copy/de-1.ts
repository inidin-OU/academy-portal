/** The mail texts in de, part 1 of 2 (the parts in the order the language lists them). */
import { purposeName, statementActionName, supportActionName, supportAdminActionName } from "./names.js";
import type { Lang } from "./types.js";

export const DE_1 = {
  rights_exception: {
    subject: (v) => `${v.organisation} setzt eine Verarbeitung Ihrer Daten fort`,
    intro: (v) =>
      `Sie haben die Verarbeitung Ihrer Daten eingeschränkt. ${v.organisation} hat für „${purposeName("de", v.topic)}“ eine Ausnahme eingetragen: Diese Verarbeitung läuft trotz der Einschränkung weiter (Art. 18 Abs. 2 DSGVO). Die angegebene Begründung:`,
    button: "Meine Daten ansehen",
    expiry: "Alles andere, was Ihre Einschränkung umfasst, bleibt eingeschränkt.",
    ignore:
      "Sie erhalten diese E-Mail, weil Sie die Verarbeitung Ihrer Daten eingeschränkt haben. Wenn Sie nicht einverstanden sind, teilen Sie es mit, zum Beispiel in einem Support-Ticket.",
  },
  rights_lift_announced: {
    subject: (v) => `${v.organisation} hebt die Einschränkung Ihrer Daten am ${v.when ?? ""} auf`,
    intro: (v) =>
      `Sie haben die Verarbeitung Ihrer Daten eingeschränkt. ${v.organisation} hat Ihren Antrag geprüft und hebt die Einschränkung am ${v.when ?? ""} auf, für die Verarbeitung, für die es verantwortlich ist (Art. 18 Abs. 3 DSGVO). Die angegebene Begründung:`,
    button: "Meine Daten ansehen",
    expiry:
      "Bis dahin bleibt die Einschränkung bestehen. Wenn Sie nicht einverstanden sind, teilen Sie es vor diesem Datum mit; Sie können Ihre Einschränkung auch selbst unter „Mein Konto“ → „Meine Daten“ ändern oder aufheben.",
    ignore: "Sie erhalten diese E-Mail, weil Sie informiert werden müssen, bevor eine Einschränkung aufgehoben wird.",
  },
  notice_received: {
    subject: (v) => `Ihre Meldung #${v.count ?? ""}: eingegangen`,
    intro: (v) =>
      `Wir haben Ihre Meldung zu „${v.topic ?? ""}“ am ${v.when ?? ""} erhalten. ${v.organisation} prüft sie und teilt Ihnen die Entscheidung mit.`,
    button: "Academy öffnen",
    expiry: "Bitte bewahren Sie die Nummer auf: Sie bezeichnet Ihre Meldung, wenn Sie uns dazu schreiben.",
    ignore: "Sie erhalten diese E-Mail, weil Sie einen Inhalt gemeldet haben. Wenn nicht, können Sie sie ignorieren.",
  },
  notice_decided: {
    subject: (v) => `Ihre Meldung #${v.count ?? ""}: Entscheidung`,
    intro: (v) => `${v.organisation} hat über Ihre Meldung zu „${v.topic ?? ""}“ entschieden (${v.when ?? ""}).`,
    button: "Überprüfung verlangen",
    expiry: "Nennen Sie die Nummer, wenn Sie uns dazu schreiben.",
    ignore: "Sie erhalten diese E-Mail, weil Sie einen Inhalt gemeldet haben.",
  },
  statement_of_reasons: {
    subject: (v) => `${v.organisation}: eine Entscheidung zu „${v.topic ?? ""}“`,
    intro: (v) =>
      `${v.organisation} hat ${statementActionName("de", v.inviter)} (${v.when ?? ""}). Das sind die Gründe (Art. 17 des Gesetzes über digitale Dienste):`,
    button: "Überprüfung verlangen",
    expiry: "Bewahren Sie diese Begründung für Ihre Unterlagen auf.",
    ignore: "Sie erhalten diese E-Mail, weil die Entscheidung Sie oder Ihren Inhalt betrifft.",
  },
  notice_to_organisation: {
    subject: (v) => `${v.organisation}: neue Meldung zu einem Inhalt`,
    intro: (v) =>
      `Jemand hat am ${v.when ?? ""} einen Inhalt von ${v.organisation} gemeldet. Bitte prüfen Sie die Meldung in der Academy und entscheiden Sie, was mit dem Inhalt geschieht. Ist sie nach ${v.count ?? ""} Tagen noch offen, entscheidet das Team der Plattform.`,
    button: "Gemeldete Inhalte ansehen",
    expiry:
      "Aus Datenschutzgründen enthält diese E-Mail keine Einzelheiten; Sie sehen sie in der Academy, nachdem Sie sich angemeldet haben.",
    ignore: "Sie erhalten diese E-Mail, weil Sie Ihre Organisation in der Academy verwalten.",
  },
  support_action: {
    subject: (v) => `${v.organisation}: Unser Support hat ${supportActionName("de", v.topic)}`,
    intro: (v) =>
      `Der Support der Plattform hat am ${v.when ?? ""} ${supportActionName("de", v.topic)} (Ihr Konto bei ${v.organisation}). Wir informieren Sie über jede solche Änderung, damit Ihnen eine auffällt, um die Sie nicht gebeten haben.`,
    button: "Melden, falls Sie es nicht waren",
    expiry: "Wenn Sie darum gebeten haben, ist nichts weiter nötig.",
    ignore:
      "Wenn Sie nicht darum gebeten haben, melden Sie es uns sofort über die Schaltfläche oben (anmelden, Passwort ändern, zweiten Schritt neu einrichten). Wenn Sie sich nicht anmelden können, nutzen Sie das Kontaktformular auf unserer Website.",
  },
  support_action_admins: {
    subject: (v) => `${v.organisation}: Der Plattform-Support hat am Konto eines Mitglieds gehandelt`,
    intro: (v) =>
      `Am ${v.when ?? ""} hat das Support-Team der Plattform am Konto von ${v.inviter ?? ""} in ${v.organisation} gehandelt: ${supportAdminActionName("de", v.topic)}. Über ihre Personen entscheidet Ihre Organisation; wir informieren ihre globale Administration über jeden solchen Schritt.`,
    button: "Audit-Log öffnen",
    expiry: "Das Audit-Log Ihrer Organisation hält den Schritt mit seinem Bezug fest.",
    ignore:
      "Sie erhalten diese E-Mail, weil Sie zur globalen Administration Ihrer Organisation gehören. Hat niemand in Ihrer Organisation darum gebeten, antworten Sie sofort auf das Ticket oder reichen Sie eine Beschwerde ein.",
  },
  unsubscribe: {
    line: "Sie erhalten diese E-Mail, weil Sie zugestimmt haben. Mit einem Klick abmelden, ohne Anmeldung:",
    link: "Abmelden",
  },
  companion_news: {
    subject: () => "Ihr Lernbegleiter hat etwas Neues für Sie",
    intro: () =>
      "Ihr Lernbegleiter hat etwas Neues für Sie. Öffnen Sie ihn, um es zu sehen; zum Schutz Ihrer Daten steht es nicht in dieser E-Mail.",
    button: "Lernbegleiter öffnen",
    expiry: "Sie bekommen höchstens eine solche E-Mail am Tag.",
    ignore: "Sie können diese E-Mails unter „Was der Begleiter über mich weiß“ abschalten.",
  },
  hr_sync_failed: {
    subject: () => "HR-Abgleich benötigt Aufmerksamkeit",
    intro: () =>
      "Der HR-Abgleich konnte nicht sicher abgeschlossen werden. Der fehlgeschlagene Datenstand wurde nicht übernommen. Prüfen Sie das Abgleichprotokoll in der Verwaltung und erstellen Sie bei Bedarf eine neue Vorschau.",
    button: "HR-Einstellungen öffnen",
    expiry: "Sie erhalten höchstens eine Warnung pro Tag, bis ein Lauf erfolgreich ist.",
    ignore: "Sie erhalten diese Nachricht als Administration der Organisation.",
  },
  purchase_confirmed: {
    subject: (v) => `Ihr Kauf: ${v.topic ?? ""}`,
    intro: (v) =>
      `Vielen Dank: Sie haben „${v.topic ?? ""}“ bei ${v.organisation} gekauft. Diese E-Mail bestätigt Ihren Kauf; bitte bewahren Sie sie auf.`,
    button: "Jetzt öffnen",
    expiry: "Rechnungen und Belege finden Sie unter „Käufe & Rechnungen“.",
    ignore: "Sie erhalten diese E-Mail, weil Sie diesen Kauf getätigt haben.",
  },
  contract_new_version: {
    subject: (v) => `Neue Version: ${v.topic ?? ""}`,
    intro: (v) =>
      `„${v.topic ?? ""}“ zwischen ${v.organisation} und uns hat eine neue Version. Sie wird am ${v.when ?? ""} wirksam. Bitte lesen Sie sie und nehmen Sie sie unter Organisation → Verträge an.`,
    button: "Zu den Verträgen",
    expiry: "Bis dahin können Sie stattdessen kündigen (Bedingungen für Organisationen § 14).",
    ignore: "Sie erhalten diese E-Mail als globaler Administrator der Organisation.",
  },
  contract_to_accept: {
    subject: (v) => `Bitte annehmen: ${v.topic ?? ""}`,
    intro: (v) =>
      `${v.organisation} nutzt die Academy nach „${v.topic ?? ""}“. Ein globaler Administrator nimmt sie unter Organisation → Verträge an.`,
    button: "Zu den Verträgen",
    expiry: "Für den Verkauf über den Marktplatz braucht es die angenommenen Bedingungen für Organisationen.",
    ignore: "Sie erhalten diese E-Mail als globaler Administrator der Organisation.",
  },
  restriction_notice: {
    subject: (v) => `Eine Entscheidung zu ${v.organisation}: ${v.topic ?? ""}`,
    intro: (v) =>
      `Wir haben eine Entscheidung zu ${v.organisation} getroffen: ${v.topic ?? ""}, ab ${v.when ?? ""}. Das sind unsere Gründe:`,
    button: "Antworten oder beschweren",
    expiry:
      "Sie können den Sachverhalt klären und sich über die Entscheidung beschweren; wir antworten binnen 14 Tagen.",
    ignore:
      "Sie erhalten diese E-Mail als globaler Administrator der Organisation (Bedingungen für Organisationen § 12).",
  },
  restriction_lifted: {
    subject: (v) => `Aufgehoben: ${v.topic ?? ""}`,
    intro: (v) => `Wir haben unsere Entscheidung zu ${v.organisation} aufgehoben: ${v.topic ?? ""}.`,
    button: "Zu den Verträgen",
    expiry: "Sonst ändert sich nichts.",
    ignore: "Sie erhalten diese E-Mail als globaler Administrator der Organisation.",
  },
  mascot_block_lifted: {
    subject: (v) => `Sperre aufgehoben: ${v.topic ?? ""}`,
    intro: (v) =>
      `Wir haben unsere Sperre des Maskottchens von ${v.organisation} aufgehoben: ${v.topic ?? ""}. Die Personen Ihrer Organisation sehen es wieder so, wie Sie es eingerichtet haben.`,
    button: "Zum Maskottchen",
    expiry: "Sonst ändert sich nichts.",
    ignore: "Sie erhalten diese E-Mail als globaler Administrator der Organisation.",
  },
  organisation_erasure_notice: {
    subject: (v) => `${v.organisation} wird am ${v.when ?? ""} gelöscht`,
    intro: (v) =>
      `${v.organisation} hat die Academy verlassen, und die Frist zum Abruf der Daten ist vorbei. Am ${v.when ?? ""} löschen wir die Organisation mit allen Daten: den Konten ihrer Mitglieder darin, Kursen, Medien, Nachweisen und Einstellungen. KI-Videos, die die Academy bei HeyGen oder Synthesia erstellt hat, und die LiveAvatar-Kontexte werden dort gelöscht, soweit deren Schnittstelle es erlaubt.`,
    button: "Daten jetzt exportieren",
    expiry:
      "Bis dahin können Sie sich noch anmelden und alles unter Organisation → Verträge exportieren. Rechnungen und Zahlungsbelege, die wir gesetzlich aufbewahren müssen, bleiben für diese Zeit erhalten.",
    ignore:
      "Sie erhalten diese E-Mail als globaler Administrator der Organisation (Bedingungen für Organisationen § 11 und § 16).",
  },
  marketplace_terms_changed: {
    subject: (v) => `${v.organisation}: Die Bedingungen des Marktplatzes ändern sich am ${v.when ?? ""}`,
    intro: (v) =>
      `Die Bedingungen für den Verkauf über den Marktplatz der Plattform ändern sich für ${v.organisation}. Die Änderung wird am ${v.when ?? ""} wirksam und gilt für Verkäufe ab dann. Was sich ändert:`,
    button: "Zu Verkauf und Zahlungen",
    expiry:
      "Bis dahin können Sie den Verkauf über den Marktplatz beenden oder die Bedingungen für Organisationen zum Zeitpunkt der Änderung kündigen (§ 14).",
    ignore: "Sie erhalten diese E-Mail als globaler Administrator der Organisation.",
  },
  marketplace_terms_withdrawn: {
    subject: (v) => `${v.organisation}: Die angekündigte Änderung der Marktplatz-Bedingungen entfällt`,
    intro: (v) =>
      `Die Änderung der Marktplatz-Bedingungen, die wir für ${v.organisation} zum ${v.when ?? ""} angekündigt haben, findet nicht statt. Ihre Bedingungen bleiben, wie sie sind.`,
    button: "Zu Verkauf und Zahlungen",
    expiry: "Für Ihre Verkäufe ändert sich nichts.",
    ignore: "Sie erhalten diese E-Mail als globaler Administrator der Organisation.",
  },
  organisation_erased: {
    subject: (v) => `${v.organisation} wurde gelöscht`,
    intro: (v) =>
      `Wir haben ${v.organisation} am ${v.when ?? ""} aus der Academy gelöscht, mit ihren Daten, Dateien und den Konten ihrer Mitglieder darin.`,
    button: "Zur Academy",
    expiry:
      "Rechnungen und Zahlungsbelege, die wir gesetzlich aufbewahren müssen, bleiben für diese Zeit erhalten. Was HeyGen oder Synthesia über ihre Schnittstelle nicht löschen konnten, bleibt in Ihrem Konto dort, bis Sie es löschen.",
    ignore:
      "Sie erhalten diese E-Mail als bisheriger globaler Administrator der Organisation; sie bestätigt die Löschung (Bedingungen für Organisationen § 11 Abs. 3).",
  },
  export_ready: {
    subject: (v) => `Ihr Export von ${v.organisation} ist fertig`,
    intro: (v) =>
      `Der Export aller Daten von ${v.organisation} in der Academy steht zum Download bereit. Er bleibt bis ${v.when ?? ""} verfügbar.`,
    button: "Export herunterladen",
    expiry: "Bewahren Sie ihn sicher auf: Er enthält personenbezogene Daten Ihrer Mitglieder.",
    ignore: "Sie erhalten diese E-Mail, weil Sie den Export angefordert haben.",
  },
  maintenance_announced: {
    subject: (v) => `Geplante Wartung der Academy: ${v.when ?? ""}`,
    intro: (v) =>
      `Am ${v.when ?? ""} warten wir die Academy. In dieser Zeit ist sie nicht erreichbar: Sie können sich nicht anmelden, und alle Angemeldeten werden zu Beginn der Wartung automatisch abgemeldet.`,
    button: "Zur Academy",
    expiry:
      "Wir melden uns, falls sich der Zeitpunkt ändert. Sind wir früher fertig, können Sie sich sofort wieder anmelden.",
    ignore:
      "Sie erhalten diese E-Mail, weil Sie ein Konto in der Academy haben. Hinweise zum Betrieb des Dienstes erhalten Sie unabhängig von Ihren Benachrichtigungs-Einstellungen.",
  },
  maintenance_changed: {
    subject: (v) => `Neuer Termin für die Wartung der Academy: ${v.when ?? ""}`,
    intro: (v) =>
      `Wir haben die angekündigte Wartung der Academy verschoben. Sie findet jetzt am ${v.when ?? ""} statt. In dieser Zeit ist die Academy nicht erreichbar, und alle Angemeldeten werden zu Beginn automatisch abgemeldet.`,
    button: "Zur Academy",
    expiry:
      "Wir melden uns, falls sich der Zeitpunkt ändert. Sind wir früher fertig, können Sie sich sofort wieder anmelden.",
    ignore:
      "Sie erhalten diese E-Mail, weil Sie ein Konto in der Academy haben. Hinweise zum Betrieb des Dienstes erhalten Sie unabhängig von Ihren Benachrichtigungs-Einstellungen.",
  },
  maintenance_cancelled: {
    subject: () => "Wartung der Academy abgesagt",
    intro: (v) =>
      `Die für ${v.when ?? ""} geplante Wartung der Academy findet nicht statt. Sie können die Academy wie gewohnt nutzen.`,
    button: "Zur Academy",
    expiry: "Sonst ändert sich nichts.",
    ignore:
      "Sie erhalten diese E-Mail, weil Sie ein Konto in der Academy haben. Hinweise zum Betrieb des Dienstes erhalten Sie unabhängig von Ihren Benachrichtigungs-Einstellungen.",
  },
  maintenance_live_affected: {
    subject: (v) => `Ihre Live-Sitzung und die Wartung der Academy: ${v.when ?? ""}`,
    intro: (v) =>
      `Am ${v.when ?? ""} wird die Academy gewartet. Diese Live-Sitzungen, an denen Sie teilnehmen, fallen in diese Zeit, und ihr Live-Raum ist dann nicht verfügbar:`,
    button: "Zur Academy",
    expiry: "Ändert sich die Zeit der Wartung, schreiben wir Ihnen erneut.",
    ignore:
      "Sie erhalten diese E-Mail, weil Sie diese Sitzungen leiten, darin präsentieren oder dafür angemeldet sind. Hinweise zum Betrieb des Dienstes erreichen Sie unabhängig von Ihren Benachrichtigungseinstellungen.",
  },
  maintenance: {
    save: (start) =>
      `Bitte speichern Sie Ihre Arbeit rechtzeitig und melden Sie sich vor ${start} ab. Was zu Beginn der Wartung nicht gespeichert ist (ein offener Text im Editor, eine Antwort in einem Test, ein laufendes Gespräch), geht verloren.`,
    courses:
      "Kurse, die gerade erstellt werden, halten an und laufen danach von selbst weiter; neue starten nach der Wartung.",
    lab: "Der Stand Ihrer Lab-Umgebung wird zu Beginn der Wartung gesichert.",
    live: "Live-Sitzungen und Live-Termine in dieser Zeit finden nicht statt.",
    liveHost:
      "Sie leiten oder präsentieren mindestens eine davon: Bitte verschieben Sie sie auf eine andere Zeit oder sagen Sie sie ab, damit die Teilnehmenden rechtzeitig Bescheid wissen. Die Academy informiert sie dann.",
    liveGuest:
      "Ob eine Sitzung verschoben wird, entscheidet ihre Leitung; die Academy gibt Ihnen dann Bescheid. Bis dahin planen Sie bitte um die Wartung herum.",
    payments: "Zahlungen sind in dieser Zeit nicht möglich.",
    note: (n) => `Vom Academy-Team: ${n}`,
  },
  hello: (n) => `Hallo ${n},`,
  fallback: "Falls die Schaltfläche nicht funktioniert, kopieren Sie diesen Link in Ihren Browser:",
  replyByMail:
    "Antworten Sie einfach auf diese E-Mail, um im Ticket zu antworten; schreiben Sie über den zitierten Text.",
  calendar: {
    attached: "Den Kalendereintrag finden Sie im Anhang; Ihr Kalender aktualisiert ihn, wenn sich etwas ändert.",
    outlook: "Der Termin steht in Ihrem Outlook-Kalender.",
    removed: "Die angehängte Kalenderdatei entfernt den Termin aus Ihrem Kalender.",
    removed_outlook: "Der Termin wurde aus Ihrem Outlook-Kalender entfernt.",
  },
  rescheduled: {
    subject: (v) => `Geändert: ${v.topic ?? ""}`,
    intro: (v) =>
      `„${v.topic ?? ""}“ bei ${v.organisation} hat sich geändert. Der Termin ist jetzt am ${v.when ?? ""}.`,
    button: "Zum Termin",
    expiry: "Ihre Anmeldung bleibt bestehen.",
    ignore: "Sie erhalten diese E-Mail, weil Sie angemeldet sind.",
  },
  mentoring_booked: {
    subject: (v) => `Mentoring gebucht: ${v.when ?? ""}`,
    intro: (v) =>
      `Ein Mentoring-Termin mit ${v.inviter ?? ""} ist für ${v.when ?? ""} gebucht${v.topic ? `: „${v.topic}“` : "."}`,
    button: "Zum Mentoring",
    expiry: "Zur Startzeit führt Sie der Link in das Gespräch.",
    ignore: "Sie können nicht? Sagen Sie den Termin im Mentoring-Bereich ab.",
  },
  mentoring_cancelled: {
    subject: (v) => `Mentoring abgesagt: ${v.when ?? ""}`,
    intro: (v) => `Der Mentoring-Termin mit ${v.inviter ?? ""} am ${v.when ?? ""} wurde abgesagt.`,
    button: "Zum Mentoring",
    expiry: "Einen neuen Termin können Sie im Mentoring-Bereich buchen.",
    ignore: "Sie erhalten diese E-Mail, weil es Ihr Termin war.",
  },
  magic: {
    subject: (v) => `Ihr Anmeldelink für ${v.organisation}`,
    intro: (v) =>
      `Klicken Sie auf die Schaltfläche, um sich bei ${v.organisation} anzumelden. Ein Passwort ist nicht nötig.`,
    button: "Anmelden",
    expiry: "Der Link funktioniert einmal und ist 15 Minuten gültig.",
    ignore: "Wenn Sie das nicht angefordert haben, können Sie diese E-Mail ignorieren.",
  },
  reset: {
    subject: () => "Neues Passwort festlegen",
    intro: (v) => `Jemand (hoffentlich Sie) möchte Ihr Passwort für ${v.organisation} zurücksetzen.`,
    button: "Neues Passwort festlegen",
    expiry: "Der Link funktioniert einmal und ist 1 Stunde gültig.",
    ignore: "Wenn Sie das nicht angefordert haben, ignorieren Sie diese E-Mail: Ihr Passwort bleibt unverändert.",
  },
  invite: {
    subject: (v) => `Einladung zu ${v.organisation}`,
    intro: (v) =>
      `${v.inviter ?? "Ihre Organisation"} hat Sie eingeladen, mit ${v.organisation} auf Academy zu lernen.`,
    button: "Einladung annehmen",
    expiry: "Die Einladung ist 7 Tage gültig.",
    ignore: "Wenn Sie keine Einladung erwartet haben, können Sie diese E-Mail ignorieren.",
  },
  message: {
    subject: (v) => `Neue Nachricht von ${v.inviter ?? v.organisation}`,
    intro: (v) =>
      `${v.inviter ?? "Jemand"} hat Ihnen bei ${v.organisation} geschrieben${v.topic ? `: „${v.topic}“` : "."}`,
    button: "Nachricht lesen",
    expiry: "Bitte antworten Sie in der Academy: Antworten auf diese E-Mail kommen nicht an.",
    ignore: "Sie erhalten pro Unterhaltung eine E-Mail, bis Sie sie gelesen haben.",
  },
  registered: {
    subject: (v) => `Sie sind angemeldet: ${v.topic ?? ""}`,
    intro: (v) => `Sie sind für „${v.topic ?? ""}“ bei ${v.organisation} am ${v.when ?? ""} angemeldet.`,
    button: "Zum Termin",
    expiry: "Ab der Startzeit führt Sie der Link direkt in den Termin, vorher auf seine Warteseite.",
    ignore: "Sie können nicht? Melden Sie sich auf der Seite des Termins wieder ab.",
  },
  sso_expiry: {
    subject: (v) => `Firmenanmeldung von ${v.organisation}: Der Clientschlüssel läuft am ${v.when ?? ""} ab`,
    intro: (v) =>
      `Der Clientschlüssel der Firmenanmeldung „${v.topic ?? ""}“ von ${v.organisation} läuft am ${v.when ?? ""} ab. Danach können sich Ihre Mitarbeitenden nicht mehr mit ihrem Firmenkonto anmelden. Erstellen Sie in Ihrer App-Registrierung einen neuen Schlüssel und tragen Sie ihn unter Verwaltung → Anmeldung ein.`,
    button: "Anmeldung öffnen",
    expiry: "Diese Erinnerung kommt einmal pro Schlüssel.",
    ignore: "Sie erhalten sie als Administrator der Organisation.",
  },
  webhook_paused: {
    subject: (v) => `${v.organisation}: Ein Webhook wurde pausiert`,
    intro: (v) =>
      `Zustellungen an den Webhook ${v.topic ?? ""} von ${v.organisation} sind drei Tage lang fehlgeschlagen, deshalb hat die Plattform ihn pausiert. Für ihn wird nichts mehr vorgemerkt. Prüfen Sie den empfangenden Server und schalten Sie den Webhook unter Verwaltung → Integrationen → Webhooks wieder ein; dort können Sie fehlgeschlagene Zustellungen erneut senden.`,
    button: "Webhooks öffnen",
    expiry: "Diese Nachricht kommt bei jeder Pause einmal.",
    ignore: "Sie erhalten sie als Administrator der Organisation.",
  },
} satisfies Partial<Lang>;

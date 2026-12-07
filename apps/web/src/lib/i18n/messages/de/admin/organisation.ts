// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../../en/admin/organisation";
import type { Widen } from "../../../types";

export default {
  organisation: {
    parts: {
      general: "Allgemein",
      page: "Öffentliche Seite",
      legal: "Rechtliche Hinweise",
      branding: "Portal-Darstellung",
      domain: "Eigene Domain",
      minors: "Minderjährige",
    },
    title: "Profil",
    hint: "Name und Beschreibung Ihrer Organisation erscheinen auf ihrer öffentlichen Seite, im Anbieterverzeichnis, bei der Anmeldung, auf Abzeichen und in E-Mails.",
    name: "Name",
    slug: "Die Adresse Ihrer Seite bleibt beim Umbenennen gleich: /o/{slug}",
    region: {
      label: "Land für Telefonnummern",
      hint: "{country}. Telefonnummern, die so geschrieben sind, wie man dort wählt, ohne + oder führende 0, werden in Fragen an die KI und in Dokumenten Ihrer Wissensquellen erkannt und maskiert.",
      hintSeat: "Zweistelliger Ländercode, z. B. DE oder FR. Ohne Angabe gilt Ihr Sitz: {country}.",
      hintNone:
        "Zweistelliger Ländercode, z. B. DE oder FR. Ohne Angabe werden Telefonnummern nur an ihrer Form erkannt: mit + oder führender 0 oder in Blöcken geschrieben.",
    },
    timeZone: {
      label: "Zeitzone der Organisation",
      hint: "Plan-Monat, Statistik und Fristen der Organisation gelten in dieser Zone. Neue HR-Verbindungen beginnen in ihr.",
      earlier: "In {zone} beginnen die Tage und der Monat der Organisation {hours} Std. früher als jetzt.",
      later: "In {zone} beginnen die Tage und der Monat der Organisation {hours} Std. später als jetzt.",
      same: "In {zone} beginnen die Tage und der Monat der Organisation zur selben Zeit wie jetzt.",
      confirm: "Zeitzone ändern",
    },
    tagline: "Kurzbeschreibung",
    taglineHint: "Ein bis zwei Sätze für den Kopf Ihrer Seite und das Anbieterverzeichnis. Noch {count} Zeichen.",
    about: "Über uns (optional)",
    aboutHint: "Eine ausführlichere Vorstellung. Absätze trennen Sie mit einer Leerzeile.",
    saved: "Profil gespeichert.",
    unsaved: "Ungespeicherte Änderungen",
    publish: {
      title: "Öffentliche Seite",
      hint: "Eine Seite mit Ihrem Logo, Ihrer Beschreibung, Ihren öffentlichen Kursen und Ihren Trainern, die auch im Anbieterverzeichnis aufgeführt ist. Sie ist für Personen sichtbar, die auf der Plattform angemeldet sind; alle anderen müssen sich zunächst registrieren.",
      label: "Seite veröffentlichen",
      address: "Adresse:",
      online: "Online",
      offline: "Nicht veröffentlicht",
      view: "Seite öffnen",
      on: "Ihre Seite ist online.",
      off: "Ihre Seite ist offline.",
      internal:
        "Ihre Organisation nutzt die Academy nur für ihre eigenen Leute und hat deshalb keine öffentliche Seite. Logo und Beschreibungen unten erscheinen weiterhin in Ihrem Portal.",
    },
    audience: {
      title: "Wer die Academy nutzt",
      hint: "Ob Sie nur Ihre eigenen Leute schulen oder auch Personen von außerhalb. Davon hängt ab, was das Portal Ihnen anbietet: Eine öffentliche Seite, Preise und Verkauf gibt es nur mit externen Teilnehmenden, und nur dann brauchen Sie eigene Rechtstexte.",
      unconfirmed: "Bitte prüfen",
      confirmedBy: "Bestätigt von {name} am {date}.",
      someone: "eine frühere Administratorin oder ein früherer Administrator",
      kinds: {
        internal: "Nur unsere eigenen Leute",
        external: "Auch mit externen Teilnehmenden",
      },
      hints: {
        internal:
          "Beschäftigte, Auszubildende, Praktikantinnen und Praktikanten und alle, die für Sie arbeiten, auch Freiberufler. Keine öffentliche Seite, keine Preise, kein Verkauf.",
        external:
          "Zusätzlich Kundinnen und Kunden oder freie Lernende von außerhalb, kostenlos oder kostenpflichtig: öffentliche Seite, Preise und Verkauf, mit Ihren eigenen Rechtstexten.",
      },
      staffInformed:
        "Wir informieren unsere eigenen Leute selbst darüber, wie ihre Daten verarbeitet werden (zum Beispiel in unseren Datenschutzhinweisen für Beschäftigte).",
      save: "Speichern",
      confirm: "Bestätigen",
      globalAdminsOnly: "Eine globale Administratorin oder ein globaler Administrator bestätigt oder ändert das.",
      leaving: {
        title: "Wechsel zu „Nur unsere eigenen Leute“:",
        page: "Ihre öffentliche Seite geht offline.",
        prices:
          "Angebote mit Preis: {count}. Ihre Preise entfallen; öffentliche Kurse und Live-Sitzungen werden intern.",
        noNew: "Ab dann kann niemand von außerhalb mehr beitreten oder kaufen.",
        learners:
          "Externe Lernende: {count}. Sie behalten, was sie gekauft oder gebucht haben; Erstattungen, Rechnungen und Auszahlungen laufen weiter.",
        subscriptions: "Laufende Abonnements: {count}. Beenden Sie sie zuerst.",
      },
      employeeNotice: "Ihre Datenschutzhinweise für Beschäftigte (optional)",
      employeeNoticeHint:
        "Ein Link auf Ihre eigenen Hinweise, zum Beispiel im Intranet. Die Hinweise für Ihre Mitglieder verlinken ihn neben der Datenschutzerklärung der Plattform. Ohne Link steht dort, dass Ihre Organisation für die Daten am Arbeitsplatz verantwortlich ist.",
      employeeNoticeSaved: "Gespeichert.",
    },
    mascot: {
      parts: {
        choice: "Auswahl",
        names: "Name & Informationen",
        pictures: "Bilder",
        speech: "Sprache",
        remove: "Löschen",
        rightsFirst: "Um Audiodateien hinzuzufügen, bestätigen Sie bitte zunächst die Rechte unter „Bilder“.",
        removeHint: "Löscht Ihr eigenes Maskottchen-Set; das Standard-Maskottchen der Plattform wird dann angezeigt.",
      },
      title: "Aussehen des Lernbegleiters",
      hint: "So sehen Ihre Mitarbeitenden den KI-Lernbegleiter. Er ist stets als „KI“ gekennzeichnet.",
      operator: "Maskottchen",
      operatorHint: "Die Plattformfigur mit ihren Gesichtern und Posen.",
      neutral: "Neutral",
      neutralHint: "Eine schlichte Figur ohne Charakter.",
      saved: "Gespeichert. Ihre Mitarbeitenden sehen die Änderung beim nächsten Öffnen des Portals.",
      own: "Eigenes Maskottchen",
      ownHint: "Die eigene Figur Ihrer Organisation, die im Folgenden eingerichtet wird.",
      ownNoFeature:
        "In Ihrem Tarif ist kein eigenes Maskottchen enthalten. Die beiden höheren Tarife bieten diese Option.",
      ownGlobalOnly: "Nur globale Administrator:innen können das eigene Maskottchen auswählen und ändern.",
      fallbackPlan:
        "Ihr Tarif umfasst kein eigenes Maskottchen mehr, daher sehen Ihre Mitarbeiter die Plattformfigur. Ihr Set wird beibehalten und wieder angezeigt, sobald Ihr Tarif dies wieder vorsieht.",
      fallbackNoSet:
        "Solange Ihr Set noch keine Bilder enthält, sehen Ihre Mitarbeiter die Standardfigur der Plattform.",
      fallbackBlocked:
        "Wenn Ihr eigenes Maskottchen gesperrt ist, sehen Ihre Mitarbeiter so lange die Standardfigur der Plattform. Ihr Set bleibt davon unberührt.",
      blocks: {
        title: "Von der Plattform gesperrt",
        intro:
          "Die Plattform hat die hier aufgeführten Inhalte gesperrt. Ihre Nutzer sehen diese Inhalte nicht, solange die Sperre besteht; es wird nichts von Ihrem Maskottchen entfernt oder geändert. Nur die Plattform kann eine Sperre aufheben.",
        set: "Gesamtes Maskottchen: Ihre Mitarbeiter sehen die Standardfigur der Plattform.",
        slot: "Bild {slot}: Ihre Nutzer sehen ein verwandtes Bild aus Ihrem Set oder die neutrale Figur.",
        speech: "Sprachschleife {variant}: Ihre Nutzer können diese weder sehen noch hören.",
        since: "Seit {date}",
        reason: "Grund: {facts}",
        law: "Rechtsgrundlage: Gesetz, {rule}",
        terms: "Rechtsgrundlage: die Nutzungsbedingungen, {rule}",
        statement: "Begründung Nr. {ref}, die auch per E-Mail an Ihre globalen Administratoren gesendet wurde.",
        change:
          "Sie können die Bilder Ihres Maskottchens weiterhin ändern. Ein Bild oder eine Sprachschleife, die Sie ersetzen, bleibt gesperrt, bis die Plattform die Sperre aufhebt. Sie können es auch so belassen und eine Überprüfung beantragen.",
        review: "Überprüfung beantragen",
        previewOnlyYou:
          "Gesperrt – nur Sie sehen diese Vorschau als globaler Administrator. Ihre Mitarbeiter sehen sie nicht.",
      },
      set: {
        title: "Ihr eigenes Maskottchen",
        intro:
          "Der Name und die Bilder Ihrer Figur. Ihre Mitarbeiter sehen sie nur, wenn Sie oben „Eigenes Maskottchen“ auswählen. Ein Feld ohne Bild zeigt ein passendes Bild aus Ihrer Sammlung, danach die neutrale Figur, niemals die der Plattform.",
        none: "Geben Sie Ihrer Figur zunächst einen Namen; fügen Sie anschließend die Bilder hinzu.",
        name: "Name",
        nameHint: "So wie es geschrieben steht, z. B. auf dem Bildschirm.",
        spokenName: "Gesprochener Name",
        spokenNameHint: "Schreiben Sie ihn so, wie er klingt, falls er falsch ausgesprochen werden könnte.",
        save: "Speichern",
        saved: "Gespeichert.",
        readOnly: "Nur globale Administratoren können das eigene Maskottchen ändern.",
        noFeature:
          "In Ihrem Tarif ist kein eigenes Maskottchen enthalten: Sie können Ihre Sammlung ansehen und löschen, aber keine neuen Einträge hinzufügen.",
      },
      about: {
        title: "Über die Figur",
        hint: "Beschreibe pro Sprache, wer die Figur ist, ihren Charakter und eine kurze Geschichte. Der Lernassistent nutzt diese Angaben, wenn er nach seiner Identität gefragt wird. Er bleibt eine KI und gibt dies offen zu.",
        rules: "Klartext, maximal {max} Zeichen pro Sprache. Keine HTML-Tags, Links oder Webadressen.",
        save: "Text speichern",
      },
      rights: {
        label: "Wir besitzen die Rechte an diesen Bildern.",
        hint: "Bestätigen Sie dies vor jedem Upload. Die Bestätigung wird zusammen mit dem Set und im Prüfprotokoll gespeichert.",
        needed: "Vergewissern Sie sich zunächst, dass Ihre Organisation die Rechte an diesen Bildern besitzt.",
      },
      folder: {
        title: "Ordner hochladen",
        hint: "Wählen Sie einen Ordner mit Bildern, die nach ihren Slots benannt sind, z. B. „emoji.smile.png“ oder „role.courses.portrait.png“ (PNG, WebP oder JPEG, jeweils bis zu 15 MB und 4.096 px). Sprachschleifen werden in Ordnern wie „speech.nod/“ abgelegt, wobei jeder Ordner seine eigene WebM-Datei, sein Sprite und die Datei „timing.json“ enthält. Am Ende werden alle Elemente gemeinsam live geschaltet.",
        choose: "Ordner auswählen",
        plan: "{pictures} Bilder, {speech} Sprachschleifen, {skipped} übersprungen.",
        done: "{done}Bilder und Sprachschleifen sind live.",
        nothing: "In diesem Ordner befanden sich keine verwertbaren Dateien.",
        failed: "Folgende Elemente konnten nicht verwendet werden:",
        skipped: "Übersprungen",
        skippedUnknown: "kein Slot-Name",
        skippedTwice: "zweites Bild für denselben Slot",
        skippedSpeech: "Eine Sprachschleife benötigt genau eine WebM-Datei, ein Sprite und die Datei „timing.json“",
        skippedFolder: "Kein Sprachschleifen-Ordner",
        badTiming: "Die Datei „timing.json“ konnte nicht gelesen werden.",
        draftOpen: "Ein vorheriger Upload dieses Ordners wurde nicht abgeschlossen.",
        dropDraft: "Löschen",
      },
      slots: {
        title: "Bilder",
        summary: "{slots}-Slots, {speech}-Sprachschleifen, {kb} KB.",
        none: "Noch keine Bilder.",
        empty: "Leer",
        fallsBack: "zeigt {slot} an",
        neutral: "die neutrale Figur",
        replace: "Ersetzen",
        editAlt: "Alternativtext",
        remove: "Löschen",
        confirmRemove: "Bild von {slot} entfernen? Dann sehen Ihre Nutzer {fallback}.",
        blocked: "Durch die Plattform blockiert",
        altHint:
          "Beschreibt das Bild für Personen, die es nicht sehen können. {name} steht für den Namen Ihrer Figur. Höchstens 200 Zeichen mit dem Namen. Englisch ist erforderlich.",
        cancel: "Abbrechen",
        groups: {
          emoji: "Stimmungen",
          pose: "Posen",
          role: "Bereiche",
          portrait: "Porträt",
          symbol: "Symbole",
        },
      },
      speech: {
        title: "Sprachschleifen",
        hint: "Wählen Sie den Ordner der Sprachschleife aus: WebM-Datei (VP9 mit Alpha-Kanal, quadratisch), Sprite und die Datei „timing.json“.",
        empty: "Keine",
        frames: "{frames} Frames, {ms} ms, {size} px",
        confirmRemove: "Sprachschleife {variant} entfernen?",
        blocked: "Von der Plattform blockiert",
      },
      remove: {
        button: "Entfernen",
        confirm:
          "Möchten Sie Ihr eigenes Maskottchen inklusive aller Bilder löschen? Anschließend sehen Ihre Mitarbeiter die Standardfigur der Plattform. Dieser Vorgang lässt sich nicht rückgängig machen.",
      },
    },
    logo: {
      title: "Logo",
      pageTitle: "Logo auf der öffentlichen Seite",
      hint: "JPEG, PNG oder WebP, bis 2 MB. Am besten wirkt ein breites Logo auf transparentem oder weißem Hintergrund.",
      upload: "Logo hochladen",
      replace: "Logo ersetzen",
      remove: "Entfernen",
      uploading: "Wird hochgeladen …",
      saved: "Logo gespeichert.",
    },
    contact: {
      title: "Kontakt und Links",
      hint: "Alle Angaben sind optional und werden auf Ihrer öffentlichen Seite angezeigt. Verwenden Sie https-Adressen: Die Website zeigt nur diese an.",
      website: "Website",
      email: "E-Mail",
      phone: "Telefon",
      links: "Weitere Links",
      linkLabel: "Bezeichnung, z. B. LinkedIn",
      linkUrl: "Adresse",
      addLink: "Link hinzufügen",
    },
    withdrawal: {
      title: "Widerrufsbestätigungen",
      hint: "Bevor jemand Ihre digitalen Kursinhalte kauft, muss er zwei separate Kästchen ankreuzen: seine ausdrückliche Einwilligung, dass Sie mit der Bereitstellung vor Ablauf der 14-tägigen Widerrufsfrist beginnen, und dass er sein Widerrufsrecht verliert, sobald die Bereitstellung startet. Die Bestätigungs-E-Mail nennt beide Angaben zusammen mit dem Zeitpunkt ihrer Abgabe.",
      seat: "Land Ihres Sitzes",
      seatHint:
        "Zweistelliger Ländercode, z. B. EE oder DE. Ohne Ländercode gilt das Land aus Ihren Verkäuferdaten: {country}.",
      seatHintNone: "Zweistelliger Ländercode, z. B. EE oder DE.",
      confirmations: "Vor einem Kauf beide Bestätigungen verlangen",
      required: "Pflicht für Organisationen mit Sitz in der EU oder im EWR oder ohne angegebenen Sitz.",
      optional:
        "Liegt Ihr Sitz außerhalb der EU/EWR, entscheiden Sie, ob Käufer die beiden Kästchen ankreuzen; andernfalls steht nur das Verzichtskästchen zur Auswahl.",
    },
    legal: {
      title: "Rechtstexte",
      howTitle: "Wo sie angezeigt werden und wann Sie sie benötigen",
      notSet: "Nicht festgelegt",
      set: "Einrichten",
      neededForSales: "Erforderlich für den Vertrieb",
      hint: "Ihre eigenen Rechtsdokumente werden dort eingebunden, wo sich Nutzer bei Ihnen anmelden oder kaufen. Wählen Sie für jedes Dokument, wie es bereitgestellt werden soll: als Link zu Ihrer eigenen Seite, als Termly-Richtlinie (ID, Viewer-URL oder Einbettungscode) oder direkt hier eingefügt.",
      where:
        "Sie werden im Profil Ihrer Organisation auf der Website angezeigt, solange Ihre Seite veröffentlicht ist. Angemeldete Nutzer finden sie auch im Portal. Wenn Sie nur eigene Mitarbeiter schulen, müssen Sie nichts veröffentlichen.",
      platform:
        "Die Nutzungsbedingungen und die Datenschutzerklärung der Academy gelten ebenfalls stets: Sie regeln die Nutzung der Academy selbst. Ihre eigenen Bestimmungen beziehen sich auf Ihre eigenen Aktivitäten: was Sie anbieten und verkaufen, welche KI-Anbieter Sie einbinden und wie Sie mit den Daten Ihrer Mitglieder umgehen.",
      selling:
        "Verkaufen Sie Kurse an Verbraucher? Dann benötigen Sie ein Impressum, eine Datenschutzerklärung, Verkaufsbedingungen und eigene Informationen zum Widerrufsrecht.",
      missing:
        "Ihre Seite ist online und verkauft, aber es fehlen: {documents}. Sie bleibt online; neue Preise sind erst möglich, wenn die Texte hinterlegt sind.",
      privacyMissing:
        "Ihre Datenschutzerklärung fehlt. Die Hinweise für Ihre Mitglieder verlinken dann nur die Datenschutzerklärung der Plattform und sagen, dass Ihre noch fehlt. Tragen Sie Ihre unten ein: Sie sollte abdecken, wie Ihre Organisation die Academy nutzt.",
      view: "Auf Ihrer Seite anzeigen",
      kind: "So stellen Sie sie bereit",
      kinds: {
        link: "Link",
        termly: "Termly",
        text: "Tragen Sie es hier ein",
      },
      placeholders: {
        link: "https://…",
        termly: "Termly-Richtlinien-ID, Anzeige-URL oder Einbettungscode",
      },
      write: "Schreiben",
      preview: "Vorschau",
      markdownHint:
        "Markdown wird unterstützt: Überschriften, Fettdruck, Listen, Tabellen und Links. Bilder und HTML werden nicht unterstützt. {count} Zeichen verbleiben.",
      previewEmpty: "Es gibt noch nichts zu zeigen.",
      previewNote:
        "Der veröffentlichte Text behält diese Struktur bei; sein Erscheinungsbild richtet sich nach der Seite, auf der er erscheint.",
      docs: {
        imprint: "Impressum (Anbieterangaben)",
        privacy: "Datenschutzhinweise",
        terms: "Teilnahmebedingungen",
        sales: "AGB (Verkauf)",
        withdrawal: "Widerrufsbelehrung",
      },
      hints: {
        imprint:
          "Name, Anschrift, E-Mail-Adresse, Registrierungs- und Umsatzsteuer-Identifikationsnummer Ihrer Organisation.",
        privacy:
          "Wie Sie mit den Daten Ihrer Mitglieder umgehen: Ihre Zwecke, die von Ihnen eingebundenen KI-Anbieter, E-Mails zu Ihren Angeboten, Ihr Zahlungsdienstleister.",
        terms: "Optional: Teilnahmebedingungen für Ihre Kurse und Klassen.",
        sales: "Die Bedingungen, zu denen Ihre Kurse verkauft werden.",
        withdrawal: "Das 14-tägige Widerrufsrecht für Verbraucher, einschließlich des Musterformulars.",
      },
    },
    trainers: {
      title: "Trainer auf der Seite",
      hint: "Wählen Sie aus, welche Trainer auf Ihrer Seite angezeigt werden sollen und in welcher Reihenfolge. Es können nur Trainer ausgewählt werden, die ihr öffentliches Profil aktiviert haben (Mein Konto → Profil → Öffentliches Trainerprofil).",
      none: "Noch hat kein Trainer sein öffentliches Profil eingeschaltet.",
      noneShown: "Noch werden keine Trainer gezeigt.",
      shown: "{count, plural, one {# Trainer gezeigt} other {# Trainer gezeigt}}",
      available: "Verfügbar",
      show: "Zeigen",
      hide: "Ausblenden",
      up: "{name} nach oben verschieben",
      down: "{name} nach unten verschieben",
      noHeadline: "Kein Kurztitel",
      photoPrivate: "Foto nicht öffentlich",
    },
  },
} satisfies Widen<typeof en>;

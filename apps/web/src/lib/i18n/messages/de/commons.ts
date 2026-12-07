// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/commons";
import type { Widen } from "../../types";

export default {
  media: {
    illustrate: "Bilder einfügen",
    working: "Läuft …",
    narrateProgress: "{n, plural, one {# Folie vertont …} other {# Folien vertont …}}",
    narrateDone: "{n, plural, =0 {Nichts mehr zu vertonen.} one {# Folie vertont.} other {# Folien vertont.}}",
    illustrateProgress: "{n, plural, one {# Bild eingefügt …} other {# Bilder eingefügt …}}",
    illustrateDone:
      "{n, plural, =0 {Kein neues Bild: Jede Titelfolie hat eines, oder es fand sich nichts Freies.} one {# Bild eingefügt, mit Namensnennung.} other {# Bilder eingefügt, mit Namensnennung.}}",
    videosStarted:
      "{n, plural, =0 {Keine Lektion hat Sprechertext für ein Video.} one {# Video gestartet; es erscheint in der Bibliothek des Studios.} other {# Videos gestartet; sie erscheinen in der Bibliothek des Studios.}}",
    provider: "Video-Anbieter",
    avatar: "Avatar",
  },
  runStatus: {
    queued: "Wartet",
    waiting: "Wartet auf Freigabe",
    running: "Läuft",
    done: "Fertig",
    failed: "Fehlgeschlagen",
    cancelled: "Abgebrochen",
  },
  owned: {
    features: {
      title: "Funktionen",
      hint: "Vorlesen, Hörfassung und mehr: mit Punkten oder Geld hinzufügen",
      transcript:
        "Das Transkript alles Gesprochenen gehört zu jeder Funktion und kostet nichts. Die Stimmen sind KI-Stimmen.",
      none: "Sie haben noch keine Punkte, und eine Zahlung ist hier gerade nicht möglich. Mit einem Punkte-Gutschein können Sie trotzdem Funktionen hinzufügen: Geben Sie seinen Code unten ein.",
      payMoney: "Stattdessen mit Geld bezahlen",
      payMoneyPro: "Stattdessen mit Geld bezahlen ({percent} % Pro-Rabatt)",
      orderMoney: "Für {price} hinzufügen",
      orderPoints: "Für {points} Punkte hinzufügen",
      short: "Nicht genug Punkte.",
      voucher: "Punkte-Gutschein einlösen",
      voucherPlaceholder: "Gutscheincode",
      voucherDone: "{points} Punkte gutgeschrieben.",
      ordered: "Hinzugefügt. Der Ton wird erstellt; Sie sehen ihn hier, sobald er fertig ist.",
      failed: "Das ließ sich nicht erstellen; Ihre Punkte oder Ihr Geld haben Sie zurückbekommen.",
      status: {
        pending: "wartet auf Zahlung",
        ordered: "wird erstellt",
        ready: "fertig",
        failed: "zurückgegeben",
        returned: "zurückgenommen",
      },
    },
    title: "Meine Kurse auf Anfrage",
    hint: "Für Sie erstellte Kurse. Sie gehören Ihnen: zum Lernen und zum Herunterladen, auch nach dem Ende von Pro.",
    downloads: "Herunterladen",
    ai: "KI-erstellt",
    revised: "aktualisiert am {date}",
    meta: "{lessons, plural, one {# Lektion} other {# Lektionen}} · erstellt am {date}",
    organisation: "Aus Ihrer Organisation",
    shared: "Mit Trainern geteilt",
    share: "Mit Trainern teilen",
    shareHint: "Die Trainer können ihn dann auch für andere nutzen; er bleibt in Ihren Kursen.",
    noDownloads: "Ihre Organisation erlaubt für diesen Kurs keinen Download.",
    preparing: "Wird vorbereitet …",
    formats: {
      script_pdf: "Skript (PDF)",
      slides_pdf: "Folien (PDF)",
      quizzes_pdf: "Fragen (PDF)",
      solutions_pdf: "Fragen mit Lösungen (PDF)",
      cards_tsv: "Karteikarten (Anki)",
      archive_zip: "Alles als Markdown (ZIP)",
      cmi5_zip: "cmi5-Paket",
    },
  },
  org: {
    order: {
      title: "Kurs anfragen",
      hint: "Die Kursfabrik Ihrer Organisation erstellt einen Kurs für Sie, zuerst aus deren eigenem Material, und gibt ihn Ihnen, sobald er fertig ist.",
      topic: "Thema",
      topicPlaceholder: "z. B. Mobiles Arbeiten nach unseren Regeln",
      language: "Sprache",
      submit: "Kurs anfragen",
      orders: "Ihre Anfragen",
      steps: {
        design: "Das Thema wird entworfen",
        blocks: "Bausteine werden geschrieben und geprüft",
        compose: "Der Kurs wird zusammengestellt",
      },
      failed: "Dieser Kurs konnte nicht erstellt werden. Ihnen wurde nichts berechnet.",
    },
    runs: {
      cancel: "Abbrechen",
      open: "Kurs öffnen",
    },
    settings: {
      title: "Kurse auf Anfrage",
      hint: "Ihre Mitarbeitenden können einen Kurs für sich anfragen. Er entsteht auf der KI Ihrer Organisation, zuerst aus Ihren Dokumenten; was dabei gefunden wird, bleibt in Ihrer Organisation.",
      requests: "Mitarbeitende dürfen Kurse anfragen",
      requestsHint: "Sie fragen sie unter Meine Kurse an.",
      costCap: "Budget je Kurs (€)",
      hardCap: "Harte Grenze je Kurs (€)",
      capsHint:
        "Bis zum Budget entsteht ein Kurs ohne Rückfrage; bis zur harten Grenze geht er markiert weiter; danach wartet er unten auf Ihre Freigabe.",
      downloads: "Kurse dürfen heruntergeladen werden",
      downloadsHint: "Skript, Folien, Fragen, Karteikarten und cmi5. Trainer können das je Kurs ändern.",
      limit: "Grenze je Person und Monat",
      limitHint:
        "Wie viele Kurse eine Person im Monat anfragen darf, über den Lernbegleiter oder direkt. Fehlgeschlagene und abgebrochene zählen nicht.",
      perMonth: "Kurse je Person und Monat",
      save: "Speichern",
      saved: "Gespeichert.",
    },
    studio: {
      title: "Kursstudio",
      intro:
        "Die Kursfabrik Ihrer Organisation: Lassen Sie einen Kurs für Ihre Teams erstellen oder bauen Sie ein Thema Schritt für Schritt auf. Kurse landen als Entwürfe unter Kurse, zum Prüfen und Veröffentlichen.",
      form: {
        title: "Neuer Kurs",
        hint: "Die Fabrik nimmt das passende Thema Ihrer Organisation oder legt eines an, schreibt und prüft das Fehlende mit der KI Ihrer Organisation im Rahmen ihrer Grenzen je Kurs und hinterlässt einen Kursentwurf.",
        goal: "Ziel",
        start: "Starten",
      },
      tabs: {
        topics: "Themen",
        orders: "Kursaufträge",
        ordersRunning: "Kursaufträge ({count} in Bearbeitung)",
      },
      noOrders: "Es wurde noch kein Kurs bestellt.",
    },
    downloads: {
      title: "Downloads",
      hint: "Ob die Personen, für die dieser Kurs erstellt wurde, ihn herunterladen dürfen.",
      org: "Wie in der Organisation eingestellt ({state})",
      stateOn: "erlaubt",
      stateOff: "nicht erlaubt",
      on: "Erlaubt",
      off: "Nicht erlaubt",
    },
  },
  runs: {
    course: {
      courseTitle: "Kurstitel",
      level: "Niveau",
      levels: {
        beginner: "Einstieg",
        intermediate: "Fortgeschritten",
        advanced: "Experten",
      },
      size: "Umfang",
      sizes: {
        short: "Kurz – etwa 2 Module mit je 2 Lektionen",
        medium: "Mittel – etwa 4 Module mit je 3 Lektionen",
        long: "Lang – etwa 6 Module mit je 4 Lektionen",
      },
    },
  },
} satisfies Widen<typeof en>;

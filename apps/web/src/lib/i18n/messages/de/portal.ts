// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/portal";
import type { Widen } from "../../types";

export default {
  notes: {
    title: "Meine Notizen",
    subtitle: "Alle Notizen aus Ihren Kursen, auch aus abgeschlossenen. Nur Sie sehen sie.",
    search: "Notizen durchsuchen",
    course: "Kurs",
    allCourses: "Alle Kurse",
    export: "Als Markdown herunterladen",
    fileName: "meine-notizen",
    open: "In der Lektion öffnen",
    empty:
      "Noch keine Notizen. Schreiben Sie in einer Lektion unter „Meine Notizen“ in der Seitenleiste mit; alle erscheinen dann hier.",
    count: "{count, plural, =0 {Keine Notiz passt} one {# Notiz} other {# Notizen}}",
  },
  classes: {
    creative: "Creative Space der Klasse",
    openTitle: "Offene Klassen",
    openHint: "Öffentliche Klassen dieser Organisation, denen Sie beitreten können.",
    viaCourse: "Beitritt über die Einschreibung in den Kurs „{course}“.",
    join: "Klasse beitreten",
    title: "Meine Klassen",
    subtitle: "Die Klassen, zu denen Sie gehören: ihre Kurse, Ihr Fortschritt darin und wer mit Ihnen lernt.",
    empty: "Sie sind noch in keiner Klasse. Ihr Trainer oder Ihre Organisation nimmt Sie in eine auf.",
    youTeach: "Sie unterrichten",
    teachers: "Mit {names}",
    learnerCount: "{count, plural, one {# lernende Person} other {# Lernende}}",
    courseCount: "{count, plural, one {# Kurs} other {# Kurse}}",
    courses: "Kurse der Klasse",
    coursesTab: "Kurse",
    peopleTab: "Personen",
    noCourses: "Dieser Klasse sind noch keine Kurse zugewiesen.",
    done: "Abgeschlossen",
    overdue: "Überfällig",
    percent: "{percent} % erledigt",
    due: "fällig am {date}",
    teachersTitle: "Trainer",
    learnersTitle: "Lernende ({count})",
    you: "Sie",
    group: {
      title: "Lerngruppe gründen",
      hint: "Arbeiten Sie gemeinsam an Ihren Kursen: Eine Gruppe hat gemeinsame Dokumente und einen Chat. Wen Sie auswählen, ist sofort dabei.",
      name: "Name der Gruppe",
      defaultName: "Lerngruppe {name}",
      description: "Lerngruppe aus der Klasse {name}",
      who: "Wer macht mit",
      create:
        "{count, plural, =0 {Gruppe gründen} one {Gruppe mit # Person gründen} other {Gruppe mit # Personen gründen}}",
    },
  },
  downloads: {
    title: "Downloads",
    subtitle: "Alle Dateien aus Ihren Kursen, Live-Terminen und dem Mentoring an einem Ort.",
    empty:
      "Noch keine Dateien. Hier erscheinen Kursunterlagen, Dateien aus Live-Terminen, an denen Sie teilgenommen haben, und Dateien aus Ihrem Mentoring.",
    search: "Dateien durchsuchen",
    from: "Quelle",
    allSources: "Alle Quellen",
    count: "{count, plural, =0 {Keine Datei passt} one {# Datei} other {# Dateien}}",
    by: "von {name}",
    sources: {
      course: "Kurs",
      live: "Live-Termin",
      mentoring: "Mentoring",
    },
    handouts: {
      title: "Kursunterlagen",
      editorHint:
        "Dateien zum Herunterladen für die Lernenden des Kurses: Arbeitsblätter, Folien als PDF, Checklisten. Die Lernenden finden sie auch unter Downloads.",
      add: "Dateien hinzufügen",
      uploading: "Wird hochgeladen … {percent} %",
      none: "Noch keine Kursunterlagen.",
      deleteConfirm:
        "„{name}“ löschen? Sie können die Datei 30 Tage lang aus dem Papierkorb wiederherstellen, Administratoren 60 Tage lang.",
      tooLarge: "„{name}“ ist größer als 100 MB.",
    },
  },
  courses: {
    title: "Meine Kurse",
    search: "Meine Kurse suchen",
    noMatch: "Es wurden keine Kurse gefunden, die Ihrer Suche entsprechen.",
    subtitle:
      "Was Sie gerade lernen, was Sie abgeschlossen haben, und ein Archiv der Kurse, die Ihnen nicht mehr offenstehen.",
    tabs: {
      active: "In Bearbeitung",
      done: "Abgeschlossen",
      archived: "Archiv",
    },
    empty: {
      active:
        "Kein Kurs in Bearbeitung. Hier erscheinen Kurse, die Ihnen zugewiesen sind oder allen in Ihrer Organisation offenstehen.",
      done: "Sie haben noch keinen Kurs abgeschlossen.",
      archived: "Das Archiv ist leer.",
    },
    notOpen: "Nicht mehr verfügbar",
    completedOn: "Abgeschlossen am {date}",
    lastActive: "Zuletzt bearbeitet am {date}",
    notStarted: "Noch nicht begonnen",
    notes: "{count, plural, one {# Notiz} other {# Notizen}}",
    archiveHint:
      "Diese Kurse wurden archiviert oder sind Ihnen nicht mehr zugewiesen. Ihre Notizen dazu bleiben Ihre: Sie finden sie unter Notizen.",
  },
  agents: {
    title: "Eigenen KI-Agenten verbinden",
    intro:
      "Nutzen Sie Claude, Codex, ChatGPT oder einen anderen KI-Agenten, der MCP mit Ihrer Academy spricht: Als Lernender liest er Ihre Kurse, Notizen und Nachrichten und hilft Ihnen bei der Planung und beim Lernen; als Trainer oder Administrator erstellt er Kurse und führt Ihre Arbeit gemeinsam mit Ihnen durch. Der Agent läuft gemeinsam mit Ihnen, auf Ihrem Gerät oder in Ihrem eigenen Konto beim jeweiligen Anbieter, und handelt genau mit Ihren Rechten.",
    address: "Adresse der Academy für Ihren Agenten (MCP-Server)",
    howClaude:
      "Claude (claude.ai oder Desktop-App): Anpassen → Konnektoren → Hinzufügen → Benutzerdefinierten Konnektor hinzufügen, Adresse einfügen.",
    howChatGpt:
      "ChatGPT: Einstellungen → Konnektoren (Entwicklermodus) → Erstellen, Adresse einfügen, Anmeldung „OAuth“.",
    howClaudeCode: "Claude Code auf Ihrem Rechner: Befehl unten ausführen.",
    howCodex:
      "Codex (CLI, IDE-Erweiterung oder App): Führen Sie zuerst den ersten Befehl aus, danach den zweiten. Dadurch wird die Academy in Ihrem Browser geöffnet, um sich anzumelden.",
    howConsent:
      "Ihr Agent öffnet die Academy: anmelden und auf „Erlauben“ klicken. Fertig, ohne Schlüssel zu kopieren.",
    connected: "Verbundene Agenten",
    howTitle: "So verbinden Sie einen Agenten",
    howMeta: "Claude, ChatGPT, Claude Code, Codex",
    none: "Noch kein Agent verbunden.",
    since: "verbunden am {date}",
    disconnect: "Trennen",
    disconnectConfirm: "„{name}“ trennen? Der Zugriff endet sofort.",
    skills: {
      title: "Skills für Ihren Assistenten",
      intro:
        "Skills bringen Claude oder Codex bei, wie sie in der Academy für Ihre Rollen arbeiten sollen: welche Schritte zu unternehmen sind, was sie Sie zuerst fragen müssen und was Geld kostet. Laden Sie das Paket für Ihren Assistenten herunter und installieren Sie es einmalig; es enthält die Adresse der Academy, niemals ein Passwort oder einen Schlüssel.",
      yours: "Ihre Skills",
      names: {
        basics: "Grundlagen",
        learner: "Lernen",
        trainer: "Unterricht",
        mentor: "Mentoring",
        admin: "Verwaltung",
        hr: "Personalentwicklung",
        finance: "Finanzen",
      },
      about: {
        basics: "Sicheres Arbeiten in der Academy – für alle",
        learner: "Kurse, Planung, Übungen, Labore, Zertifikate und Nachrichten",
        trainer:
          "Kurse aus eigenen Materialien, Unterrichtseinheiten, Live-Sitzungen und Bewertungen erstellen; Themenbaukästen der Kursfabrik aufbauen und verfolgen, darüber entscheiden und Aufträge starten",
        mentor: "Mentoring-Pläne, Termine, Pakete und geteiltes Material",
        admin: "Personen, Rollen, Teams, Anmeldung, Integrationen, Wissen und Sicherheit",
        hr: "Pflichtschulungen, Nachweise, Beschäftigung, Kompetenzen und Automatisierung",
        finance: "Plan, Add-ons, Vertrieb, Gutscheine und Auszahlungen",
      },
      download: {
        claude: "Download für Claude",
        codex: "Download für Codex",
      },
      version: "Version {version}",
      updated:
        "Ihre Skills haben sich seit dem letzten Download geändert (neue Rollen oder eine neuere Academy). Laden Sie sie erneut herunter und ersetzen Sie die alten.",
      howTitle: "So installieren Sie das Plugin",
      howMeta: "Claude, Claude Code, Codex",
      claudeTitle: "Claude",
      claudeUpload:
        "Claude (claude.ai oder Desktop-App): Anpassen → Plugins → Hinzufügen → Plugin hochladen, und wählen Sie die heruntergeladene Datei „academy-claude.zip“ unverändert aus.",
      claudeConnect:
        "Öffnen Sie die Registerkarte „Konnektoren“ des Plugins und verbinden Sie „academy“. Melden Sie sich bei der Academy an und klicken Sie auf „Erlauben“.",
      claudeCode:
        "Claude Code: Entpacken Sie die Datei in den Ordner .claude/skills in Ihrem Home-Ordner, sodass der Ordner .claude/skills/academy entsteht.",
      claudeCodeSignIn:
        "Starten Sie Claude Code, geben Sie /mcp ein, wählen Sie „academy“ aus und melden Sie sich in Ihrem Browser bei der Academy an.",
      codexTitle: "Codex",
      codexCopy:
        "Entpacken Sie die Datei „academy-codex.zip“ und kopieren Sie die Ordner aus „plugins/academy/skills“ in „.agents/skills“ in Ihrem Home-Ordner.",
      codexServer: "Fügen Sie den Connector Academy hinzu und melden Sie sich an: Führen Sie diese beiden Befehle aus.",
      codexApp:
        "Alternativ über die Codex-App: Fügen Sie im Codex-Plugin-Marktplatz den entpackten Ordner hinzu, starten Sie die App neu und installieren Sie das Plugin „academy“ unter „Plugins“.",
      noCredential:
        "Ihr Assistent meldet sich anschließend mit Ihrem Konto an und kann nur die Aktionen ausführen, die Ihnen selbst erlaubt sind. Die Verbindung lässt sich jederzeit unter „Verbundene Agenten“ trennen.",
    },
    appCallback: {
      body: "Ihre Anmeldung ist abgeschlossen. Die Lern-App übernimmt nun.",
      notInstalled:
        "Wenn nichts passiert, öffnen Sie die Lern-App auf diesem Gerät und melden Sie sich dort erneut an. Diese Seite behält nichts von Ihrer Anmeldung.",
    },
    appPair: {
      title: "Öffnen Sie dies mit der Lern-App",
      body: "Dieser Link verbindet die App „Learning Companion“ mit Ihrem Konto. Scannen Sie den QR-Code mit der App oder öffnen Sie den Link auf dem Gerät, auf dem die App installiert ist.",
      notInstalled:
        "Fehlt die App auf diesem Gerät, installieren Sie zuerst „Learning Companion“. Diese Seite speichert den Code nicht.",
    },
    scopeAll: "Erlaubt: alles, was Sie tun dürfen",
    scopeSome: "Erlaubt: {list}",
    scopeShort: {
      learnRead: "Ihr Lernen lesen",
      learnWrite: "für Sie lernen",
      messages: "Ihre Nachrichten",
      purchase: "Käufe",
      voice: "Sprechen und Zuhören",
    },
    scope: {
      learnRead:
        "Ihr Lernen lesen: Kurse, Lektionen, Fortschritt, Notizen, Klassen, Termine, Creative Space und Gruppen",
      learnWrite:
        "für Sie lernen: z. B. Fortschritt und Notizen speichern, Quizfragen beantworten, Sie zu Terminen anmelden, im Creative Space arbeiten",
      messages: "Ihre Nachrichten lesen und schreiben, auch mit dem Plattform-Team",
      purchase:
        "Käufe beginnen, die Sie auf der Seite des Zahlungsanbieters bezahlen, und Ihre Abonnements und Gutscheine verwalten",
      voice:
        "Sprachfunktionen: Diktat, Vorlesen und Sprachgespräche; Ihre Stimme wird dafür über unsere Server an den Sprachdienstleister übertragen.",
    },
    privacy:
      "Was Ihr Agent in der Academy liest, geht an seinen Anbieter (z. B. Anthropic oder OpenAI), nach Ihrer Vereinbarung mit ihm. Agenten ohne Anmeldung können stattdessen einen Zugangsschlüssel unten nutzen.",
    consent: {
      title: "„{name}“ mit Ihrer Academy verbinden?",
      titleUnknown: "KI-Agenten verbinden?",
      as: "Sie sind angemeldet als {name} ({email}).",
      canTitle: "Der Agent kann",
      canRead: "Ihre Kurse, Fortschritte, Notizen, Klassen, Gruppen und Nachrichten lesen",
      canAct: "für Sie handeln: z. B. Notizen anlegen, Nachrichten schreiben, einen Mentoring-Termin buchen",
      sameRights: "nie mehr, als Sie selbst dürfen",
      nothing:
        "Nichts von dem, was dieser Agent erbittet, kann erlaubt werden. Starten Sie die Verbindung in Ihrem KI-Agenten neu.",
      official: "Dies ist die eigene Lern-App der Academy. Sie darf nur, was Sie hier erlauben, wie jede andere App.",
      sendsTo: "Die Antwort geht an: {hosts}",
      warning:
        "Erlauben Sie das nur, wenn Sie die Academy gerade selbst in Ihrem KI-Agenten hinzugefügt haben. Trennen können Sie jederzeit unter Mein Konto → Meine KI-Agenten.",
      allow: "Erlauben",
      deny: "Ablehnen",
      broken: "Dieser Link ist unvollständig. Starten Sie die Verbindung in Ihrem KI-Agenten neu.",
    },
  },
  agenda: {
    title: "Demnächst",
    nothing: "Nichts Anstehendes. Neue Live-Termine, Mentoring-Termine und Nachrichten erscheinen hier.",
    live: "Live",
    liveNow: "Jetzt live",
    mentoring: "Mentoring",
    nextWith: "Nächster Termin mit {name}: {date}",
    with: "Mit {name}",
    tasks: "{count, plural, one {# offene Aufgabe} other {# offene Aufgaben}}",
    unread: "{count, plural, one {# ungelesene Nachricht} other {# ungelesene Nachrichten}}",
  },
  aiAccess: {
    title: "KI für Lernende",
    intro:
      "Studierende und Mentees bringen keine eigene KI in die Academy mit. Hier entscheiden Sie, ob sie KI nutzen dürfen: den KI-Lernbegleiter (Chat) und Übungsfragen, beides über die KI-Anbieter Ihrer Organisation. Beides zählt zu Ihrem täglichen KI-Budget. Trainer, Mentoren und Admins dürfen es immer. Den Live-Tutor schalten Sie pro Kurs frei. Ihre Lernenden können weiterhin ihren eigenen KI-Agenten von außen verbinden (Mein Konto → Meine KI-Agenten).",
    toggle: "KI-Lernbegleiter für Studierende und Mentees anbieten",
    on: "An: Sie sehen den „KI-Lernbegleiter“ im Menü, in Lektionen und auf Kursseiten.",
    off: "Aus: Sie sehen den KI-Lernbegleiter nirgends.",
    notOffered:
      "Ihre Organisation bietet den KI-Lernbegleiter nicht an. Ihren eigenen KI-Agenten können Sie unter Mein Konto → Meine KI-Agenten verbinden.",
    knowledgeToggle: "Studierende und Mentees dürfen das Firmenwissen befragen",
    knowledgeOn: "An: Der KI-Lernbegleiter antwortet auch aus den Dokumenten, die die jeweilige Person lesen darf.",
    knowledgeOff: "Aus: Nur Trainer, Mentoren und Admins können das Firmenwissen befragen.",
  },
} satisfies Widen<typeof en>;

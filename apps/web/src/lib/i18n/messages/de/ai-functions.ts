// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/ai-functions";
import type { Widen } from "../../types";

export default {
  switches: {
    title: "KI-Funktionen, die Personen einschätzen",
    intro:
      "Diese KI-Funktionen schätzen das Niveau einer Person ein oder geben Rückmeldung zu ihrer Sprache. Einstufung und Rückmeldung zur Sprache sind eingeschaltet, bis Sie sie hier ausschalten. Lernnachweise sind ausgeschaltet, bis Sie sie mit einer Bestätigung einschalten. Solange eine Funktion aus ist, kann niemand in Ihrer Organisation sie nutzen, und das Portal blendet sie aus.",
    placement: "Einstufung",
    placementHint:
      "Schätzt das Sprachniveau einer Person anhand eines kurzen Gesprächs und ihr Niveau in Bezug auf einen Lernwunsch anhand eines kurzen Quiz ein.",
    evidence: "Lernnachweis",
    evidenceHint:
      "Hält fest, was eine Person in einer Sprachübung geschafft hat. Mit genug solchen Nachweisen steigt ihr Niveau im Sprachtrainer. Erfasst wird das nur für Personen, die es im Sprachtrainer selbst einschalten, und niemand sonst sieht es. Aus: Übungen enden nur mit einer Zusammenfassung.",
    language_feedback: "Rückmeldung zur Sprache",
    language_feedbackHint:
      "Rückmeldung zu mündlichen Antworten auf Sprechaufgaben, zur Aussprache eines Satzes und nach einem Gespräch in einer Sprache.",
    on: "Ein",
    off: "Aus",
    note: "Freie Lernende der Plattform, die Ihre Kurse belegen, nutzen die KI der Plattform; für sie gelten diese Schalter nicht. Keine Rechtsberatung: Ob eine Funktion nach der KI-Verordnung als hochriskant gilt, beschreibt das Handbuch.",
  },
  evidence: {
    title: "Lernnachweise aktivieren",
    intro:
      "Lernnachweise bewerten Personen automatisch und über einen längeren Zeitraum hinweg: Dies stellt eine Profilerstellung dar (DSGVO Art. 4 Abs. 4). Bevor Sie das System aktivieren, dokumentiert Ihre Organisation, warum sie es einsetzt, auf welcher Rechtsgrundlage und wie sie das Risiko einstuft, einschließlich der Frage, ob das EU-KI-Gesetz es an dem Ort, an dem Sie es einsetzen, als hochriskant einstuft und ob eine Datenschutz-Folgenabschätzung (DSGVO Art. 35) erforderlich ist. Die Ergebnisse dürfen ausschließlich der eigenen Praxis der betroffenen Person dienen und dürfen nicht für Zugangs-, Bewertungs- oder Beschäftigungsentscheidungen verwendet werden. Dies stellt keine Rechtsberatung dar.",
    confirm:
      "Ich bestätige, dass unsere Organisation Zweck, Rechtsgrundlage und Risikoeinstufung von Lernnachweisen dokumentiert hat.",
    note: "Wo ist dies dokumentiert?",
    noteHint:
      "Beispiel: Verzeichnis der Verarbeitungstätigkeiten, Eintrag 12; Risikobewertung vom 3. November 2026. Mindestens 10 Zeichen. Wird zusammen mit dem Schalter und im Prüfprotokoll aufbewahrt.",
    switchOn: "Aktivieren",
    documented: "Dokumentiert: {note} (bestätigt durch {name} am {date})",
    someone: "ein Administrator",
  },
  staffEstimate: {
    title: "Lernschätzungen in der Kompetenzmatrix",
    intro:
      "Aus Quizantworten und Übungen schätzt das Lernmodell, wie gut jede Person eine Fähigkeit beherrscht. Andere sehen nur den Teil, den keine KI geschrieben oder bewertet hat: Administratoren und die Personalabteilung in der Kompetenzmatrix, Führungskräfte für ihre eigenen Leute, Trainer als Durchschnitt in der Kursauswertung und Ihre Organisation in ihren Exporten. Die Lernschätzung ist eingeschaltet, bis Sie sie ausschalten, aber andere sehen sie erst, wenn ein Administrator oder die Personalabteilung bestätigt, dass Ihre Organisation sie nicht zur Leistungsbeurteilung ihrer Beschäftigten nutzt. Jede Person sieht ihre eigene Schätzung immer.",
    shown:
      "Sichtbar für Administratoren, Personalabteilung, Führungskräfte und Trainer. Bestätigt von {name} am {date}.",
    unconfirmed: "Eingeschaltet, aber noch nicht sichtbar: Niemand hat den Zweck bisher bestätigt.",
    off: "Aus: Nur die Person selbst sieht sie.",
    confirm:
      "Ich bestätige, dass unsere Organisation die Lernschätzung weder zur Beurteilung der Leistung oder des Verhaltens ihrer Beschäftigten noch für Entscheidungen über deren Beschäftigungsverhältnis nutzt (KI-Verordnung, Anhang III Nr. 4 Buchst. b). Sie dient nur ihrem Lernen.",
    confirmHint:
      "Ihre Bestätigung wird mit dem Schalter und im Prüfprotokoll gespeichert, mit Ihrem Namen und dem Zeitpunkt.",
    show: "Bestätigen und anzeigen",
    switchOff: "Ausschalten",
    someone: "einem Administrator",
    note: "Ausgeschaltet sieht niemand außer der Person die Schätzungen; sie werden nicht gelöscht, und der Lernpfad der Person nutzt sie weiter. Keine Rechtsberatung.",
  },
  inform: {
    title: "Informieren Sie Ihre Mitarbeitenden",
    picked:
      "{count, plural, other {Text für Ihre Mitarbeiter: # Funktionen} one {Text für Ihre Mitarbeiter: #. Funktion}}",
    intro:
      "Informieren Sie die Beschäftigten, bevor sie KI-Funktionen bei der Arbeit nutzen (KI-Verordnung, Art. 26 Abs. 7, soweit anwendbar). Dieser Text entsteht aus den Systemkarten im Handbuch und führt für jede Funktion auf, was sie verarbeitet und wer es erhält: die Anbieter, die Sie verbunden haben. Haken Sie an, was Ihre Organisation nutzt, nennen Sie, an wen man sich wenden kann, kopieren Sie dann den Text und passen Sie ihn an. Keine Rechtsberatung.",
    include: "Funktionen im Text",
    switchedOff: "deaktiviert",
    contact: "An wen man sich mit Fragen oder einem Widerspruch wenden kann",
    contactPlaceholder: "z. B. Personalabteilung, hr@example.com",
    textLabel: "Zu kopierender Text",
    copy: "Text kopieren",
    copied: "Kopiert.",
    text: {
      heading: "KI auf unserer Lernplattform",
      intro: "Unsere Organisation nutzt auf ihrer Lernplattform folgende KI-Funktionen:",
      item: "{name}: {does} Beantwortet von {serves}.",
      processing: "Daten: {data}. Empfänger: {recipients}.",
      recipientsLocal: "Niemand außerhalb der Lernplattform; sie läuft auf einem eigenen Server",
      recipientsNone: "noch kein Anbieter: Es ist noch keiner dafür angebunden",
      recipientsUnknown: "die Anbieter, die wir hierfür eingebunden haben",
      ownServer: "unser eigener KI-Server",
      processor:
        "Die Lernplattform wird für uns von {company} als Auftragsverarbeiter betrieben. Die oben genannten Anbieter verarbeiten Daten gemäß ihren eigenen Datenverarbeitungsbedingungen; in ihren Datenschutzerklärungen ist angegeben, wo dies geschieht.",
      assesses:
        "Einstufung, Lernnachweise und Rückmeldung zur Sprache schätzen Ihr Niveau ein oder kommentieren Ihre Sprache. Sie sind Ausgangspunkte für Ihr eigenes Üben, keine Noten: Von ihnen hängen weder ein Zugang noch eine Note noch etwas an Ihrem Arbeitsverhältnis ab. Eine Einstufung läuft nur, wenn Sie sie starten. Lernnachweise werden nur erfasst, wenn Sie sie im Sprachtrainer selbst einschalten.",
      data: "Alles, was Sie in eine KI-Funktion eingeben oder sprechen, wird an den KI-Anbieter gesendet, der die Antwort liefert. KI kann Fehler machen: Prüfen Sie wichtige Antworten.",
      contact: "Fragen oder Einwände zu einer KI-Funktion: {contact}.",
      contactMissing: "[Ansprechpartner]",
      more: "Eine detaillierte Beschreibung jeder Funktion finden Sie im Handbuch unter „KI-Funktionen und Systemkarten“.",
    },
    data: {
      input: "Was Sie eingeben oder sagen",
      conversation: "das Gespräch",
      course_material: "Kursauszüge",
      companion_notes: "die Lernfortschrittsnotizen, die Sie einsehen und löschen können",
      level_goal: "Ihr Lernniveau und das Ziel der Sitzung",
      weak_topics: "die Themen, die Ihnen Schwierigkeiten bereiten",
      voice: "Ihre Stimme",
      speaking_tries: "Ihre Sprachaufnahmen",
      answers: "Ihre Antworten in Quizzen und Übungen",
      documents: "unsere Dokumente, die Sie lesen können",
      chat_messages: "Ihre Nachrichten in Teams oder Slack",
      brief_sources: "die Vorgaben des Autors und die Quellen",
      board_slides: "die Tafel oder die Folien, an denen Sie arbeiten",
      media_input: "Aufgaben, Skripte und zu übersetzende Texte",
      open_questions: "offene Fragen aus einer Live-Sitzung",
      lab_workspace: "die erfundenen Mails, Termine, Kontakte und Dateien des Labors, mit denen er arbeitet",
    },
  },
  serves: {
    organisation: "den KI-Anbietern unserer Organisation",
    platform: "den KI-Anbietern der Plattform",
    by_account: "den KI-Anbietern unserer Organisation",
    local: "der Lernplattform selbst, ohne KI-Anbieter",
  },
  cards: {
    companion: {
      name: "KI-Lernbegleiter",
      does: "Beantwortet Fragen zu Kursen und Lektionen, hilft bei der Planung des Lernstoffs und schlägt Kurse vor.",
    },
    practice: {
      name: "Übungsfragen",
      does: "Erstellt Übungsfragen zu den individuellen Schwachstellen einer Person anhand des Kursmaterials. Die Antworten werden mit der gespeicherten Lösung verglichen, nicht von der KI.",
    },
    language_partner: {
      name: "Sprachpartner",
      does: "Übt Gespräche in einer Sprache, schriftlich oder mündlich, und fasst jede Sitzung mit den neu gelernten Wörtern zusammen.",
    },
    placement: {
      name: "Einstufung",
      does: "Schätzt das Sprachniveau einer Person anhand eines kurzen Gesprächs ein, und ihr Niveau für einen Lernwunsch anhand eines kurzen Quiz, nur wenn die Person es startet. Das Ergebnis bestimmt nur ihr privates Übungsniveau.",
    },
    evidence: {
      name: "Lernnachweise",
      does: "Hält fest, was eine Person in einer Sprachübung geschafft hat. Mit genug solchen Nachweisen steigt ihr Niveau im Sprachtrainer. Nur für Personen, die es selbst einschalten; nur für sie sichtbar.",
    },
    language_feedback: {
      name: "Rückmeldung zur Sprache",
      does: "Gibt Rückmeldung zu mündlichen Antworten auf Sprechaufgaben, zur Aussprache eines Satzes und nach einem Gespräch in einer Sprache.",
    },
    speech: {
      name: "Spracheingabe und -ausgabe",
      does: "Wandelt Sprache für Diktate und Gespräche in Text um und liest Texte vor.",
    },
    knowledge: {
      name: "Wissensquellen",
      does: "Liest und ordnet die Dokumente der Organisation, weist auf Widersprüche hin und lässt den KI-Lernbegleiter aus den Dokumenten antworten, die eine Person lesen darf.",
    },
    knowledge_bot: {
      name: "Wissensbot in Teams und Slack",
      does: "Beantwortet Fragen in einem persönlichen Chat in Microsoft Teams oder Slack anhand der Wissensquellen der Organisation.",
    },
    course_factory: {
      name: "Kursfabrik",
      does: "Entwirft Themenpakete, Kursgliederungen und Lektionen für Autorinnen und Autoren und prüft sie, manche Prüfungen mit einem zweiten KI-Anbieter. Menschen entscheiden, was veröffentlicht wird.",
    },
    creative_assistants: {
      name: "Canvas- und Folienassistenten",
      does: "Schlagen Inhalte für Canvas-Flächen und Folien im Creative Space vor, und Skripte für Präsentationsvideos. Die Person übernimmt oder verwirft, was sie vorschlagen.",
    },
    live_tutor: {
      name: "Live-Tutor",
      does: "Der Live-Tutor und der Moderator senden Mikrofon-Audio sowie den autorisierten Kurs- oder Folienkontext über unseren Relay-Dienst an „OpenAI Realtime“. LiveAvatar erhält lediglich die generierte Sprachausgabe zur Darstellung des Avatars, nicht jedoch den Mikrofon-Stream oder den Kurs-/Folienkontext; eine Antwort kann dennoch personenbezogene Daten enthalten. Für die Sprachausgabe wird die KI der Organisation für ihre Mitglieder und die KI der Plattform für kostenlose Lernende genutzt. Zusätzlich erstellt das Textmodell der Organisation Antwortentwürfe auf offene Live-Fragen, die der Moderator freigeben muss.",
    },
    media: {
      name: "Medienerstellung",
      does: "Erstellt Bilder, Avatar-Videos, Sprachausgabe und Übersetzungen mithilfe der von der Organisation verknüpften Konten (z. B. HeyGen, Synthesia, FLUX, DeepL).",
    },
    workplace_agent: {
      name: "Agent im Arbeitsplatz-Labor",
      does: "Ein KI-Agent in Sitzungen des Arbeitsplatz-Labors, der mit Werkzeugen die erfundenen Mails, Termine, Kontakte und Dateien des Labors liest und schreibt, so wie Lernende ihn bitten. Er läuft nur in einer Sitzung, die die lernende Person startet, mit der KI der Organisation, die den Kurs anbietet. Jeder Aufruf wird verschlüsselt im KI-Protokoll des Laborprojekts gespeichert. Lesen können es die lernende Person, die Bearbeitenden des Projekts und die Trainer der Klasse; es wird mit dem Projekt gelöscht.",
    },
    adaptive: {
      name: "Adaptiver Lernpfad",
      does: "Schätzt anhand der Quizantworten ein, wie gut eine Person jede Kompetenz beherrscht, und schlägt vor, was als Nächstes dran ist. Ein statistisches Modell, kein Sprachmodell. Wer der Auswertung des eigenen Lernens widerspricht, wird nicht mehr geschätzt, und frühere Schätzungen sieht niemand sonst.",
    },
  },
} satisfies Widen<typeof en>;

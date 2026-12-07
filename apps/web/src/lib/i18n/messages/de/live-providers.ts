// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/live-providers";
import type { Widen } from "../../types";

export default {
  title: "Zulassung der Live-Anbieter",
  intro:
    "Im Live-Modus hört der Anbieter die Person, während sie spricht. Die Verbindung läuft über unsere Server, sodass der Anbieter ihre IP-Adresse nicht sieht. Ein Live-Modus mit dem eigenen Anbieterkonto Ihrer Organisation wird erst angeboten, wenn Sie hier seine Rechtsgrundlage, die Auftragsverarbeitungsvereinbarung und die Übermittlungsgrundlage hinterlegt haben. Bis dahin bleibt er für Ihre Mitarbeitenden gesperrt.",
  platformNote:
    "Live-Modi auf der KI der Plattform (für die eigenen Lernenden der Plattform) werden vom Plattformteam genehmigt.",
  modes: {
    live_conversation: "Live-Gespräch",
    live_transcription: "Echtzeit-Erkennung",
    live_tutor: "Live-Tutor",
    presenter: "Moderator",
  },
  modeHints: {
    live_conversation: "Sprach-zu-Sprache im Begleiter und im Sprachtrainer (OpenAI-Realtime).",
    live_transcription: "Der Text erscheint, während die Person im Konversationsmodus spricht (Mistral).",
    live_tutor:
      "Der sprechende Avatar in einem Kurs. LiveAvatar zeigt nur den Avatar an und hört niemanden; die Stimme, die zuhört und antwortet, stammt aus der Live-Konversation (OpenAI-Realtime), für die ein eigener Eintrag erforderlich ist.",
    presenter:
      "Der Avatar, der eine Präsentation hält. LiveAvatar zeigt nur den Avatar an und hört niemanden; die Stimme, die zuhört und antwortet, stammt aus der Live-Konversation (OpenAI Realtime), für die ein eigener Eintrag erforderlich ist.",
  },
  providers: {
    openai: "OpenAI",
    mistral: "Mistral",
    liveavatar: "LiveAvatar (HeyGen)",
  },
  approved: "Genehmigt",
  blocked: "Geschlossen",
  reviewDue: "Überprüfung fällig",
  record: "Eintrag hinzufügen",
  edit: "Ändern",
  remove: "Entfernen",
  removeConfirm: "Diesen Eintrag entfernen? Der Live-Modus wird für Ihre Mitarbeiter sofort geschlossen.",
  cancel: "Abbrechen",
  save: "Speichern",
  saving: "Wird gespeichert…",
  saved: "Gespeichert. Der Live-Modus ist geöffnet.",
  removed: "Entfernt. Der Live-Modus ist geschlossen.",
  legalBasis: "Rechtsgrundlage",
  legalBasisHint:
    "Beispiel: Art. 6 Abs. 1 Buchstabe b DSGVO für das von der Person initiierte Live-Gespräch; Ihre eigene Rechtsgrundlage für Ihre Mitarbeiter.",
  dpaReference: "Datenverarbeitungsvereinbarung",
  dpaReferenceHint: "Name, Datum und Ablageort.",
  transferBasis: "Übermittlung außerhalb der EU/des EWR",
  transferBases: {
    eu_only: "Keine: Verarbeitung ausschließlich in der EU/im EWR",
    adequacy: "Angemessenheitsbeschluss (z. B. EU-US-Datenschutzrahmen)",
    scc: "Standardvertragsklauseln (Art. 46)",
    other: "Weitere Garantien (Art. 46)",
  },
  transferDetails: "Betroffene Einheit und Produkt",
  transferDetailsHint:
    "Geben Sie an, welches Unternehmen die Daten erhält und auf welche Dienstleistung sich die Rechtsgrundlage bezieht (z. B. die zertifizierte Stelle in der DPF-Liste). Für die EU nennen Sie außerdem den Ort der Verarbeitung.",
  dataFlows: "Datenflüsse",
  dataFlowsHint:
    "Was an den Anbieter geht (Audio, Transkript), wie lange es gespeichert wird und ob es zum Training verwendet wird.",
  reviewOn: "Prüfung am (optional)",
  recordedBy: "Aufgezeichnet von {name} am {date}",
  recordedOn: "Aufgezeichnet am {date}",
  updatedBy: "Zuletzt geändert von {name} am {date}",
  updatedOn: "Zuletzt geändert am {date}",
  reviewOnValue: "Überprüfung unter {date}",
  closed: {
    live_conversation: "Die Live-Konversation ist noch nicht verfügbar. Die Konversation erfolgt abwechselnd.",
    live_transcription: "Die Echtzeit-Erkennung ist noch nicht verfügbar.",
    live_tutor: "Der Live-Tutor ist noch nicht verfügbar.",
    presenter: "Der Moderator ist noch nicht verfügbar.",
  },
  recordInPortal: "Erfassen Sie die Genehmigung unter „Verwalten“ → „Integrationen“ → „KI“.",
  recordInConsole: "Der Eintrag wird in der Admin-Konsole erfasst (KI → Live-Anbieter).",
} satisfies Widen<typeof en>;

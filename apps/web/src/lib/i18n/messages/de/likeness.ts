// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/likeness";
import type { Widen } from "../../types";

export default {
  title: "Einwilligung der abgebildeten Personen",
  intro:
    "Ein eigener Avatar oder eine geklonte Stimme stellt eine reale Person dar. Dokumentieren Sie hier, dass die Person eingewilligt hat – für welche Avatare und Stimmen und zu welchem Zweck. Ohne dokumentierte Einwilligung dürfen Avatar oder Stimme nicht genutzt werden. Zieht die Person ihre Einwilligung zurück, widerrufen Sie sie hier: Avatar und Stimme werden sofort gesperrt.",
  howToRevoke:
    "Personen ohne Konto widerrufen ihre Einwilligung über Sie, über das Kontaktformular der Plattform oder per E-Mail. Widerrufen Sie diese hier, sobald Sie davon Kenntnis erhalten.",
  record: "Einwilligung erfassen",
  subjectName: "Name der abgebildeten Person",
  subjectEmail: "E-Mail-Adresse (optional)",
  covers: "Geltungsbereich der Einwilligung",
  coversOptions: {
    avatar: "Gesicht und Erscheinungsbild (Avatar)",
    voice: "Stimme",
    both: "Avatar und Stimme",
  },
  scope: "Was die Person genehmigt hat",
  scopeHint: "Beispiel: Schulungsvideos der Organisation, der Live-Tutor im Kurs „Erste Hilfe“, bis Ende 2027.",
  givenOn: "Einwilligung erteilt am",
  evidenceNote: "Wo der Nachweis aufbewahrt wird (optional)",
  evidenceHint: "Beispiel: Unterzeichnetes Formular in der Personalakte.",
  items: "Avatare und Stimmen dieser Person",
  itemsHint:
    "Die ID, wie sie das Studio oder der Anbieter zeigt. Fügen Sie jeden Look des Avatars und jede Stimme hinzu. Für eine Aufnahme in der Medienbibliothek, deren sprechende Person neu vertont wird (Übersetzung, Synchronisation), wählen Sie „Medienbibliothek“ und die ID des Videos; für eine gespeicherte Stimme von Mistral deren ID.",
  provider: "Anbieter",
  kind: "Typ",
  kinds: {
    avatar: "Avatar",
    voice: "Stimme",
  },
  externalId: "ID beim Anbieter",
  label: "Name (optional)",
  addItem: "Weitere hinzufügen",
  removeItem: "Entfernen",
  confirm:
    "Ich bestätige, dass die abgebildete Person diese Einwilligung erteilt hat und der Nachweis darüber aufbewahrt wird.",
  save: "Einwilligung erfassen",
  saving: "Wird erfasst…",
  saved: "Die Einwilligung wurde erfasst.",
  list: "Erfasste Einwilligungen",
  none: "Es wurde noch keine Einwilligung erfasst.",
  filter: {
    label: "Anzeigen",
    all: "Alle Einwilligungen",
    active: "Erteilt",
    revoked: "Widerrufen",
    none: "Es gibt keine Einwilligung, die dem Filter entspricht.",
  },
  statusGiven: "Erteilt",
  statusRevoked: "Widerrufen",
  recordedBy: "Erfasst von {name} am {date}",
  recordedOn: "Erfasst am {date}",
  givenOnValue: "Erteilt am {date}",
  revokedBy: "Widerruf durch {name} am {date}",
  revokedOn: "Widerruf am {date}",
  reasonValue: "Grund: {reason}",
  revoke: "Widerrufen",
  revokeReason: "Grund und Art des Widerrufs",
  revokeReasonHint: "Beispiel: E-Mail der Person vom 9. November 2026.",
  revokeConfirm: "Widerrufen",
  revokeCancel: "Abbrechen",
  revoked: "Die Einwilligung wurde widerrufen. Die Avatare und Stimmen der Person sind gesperrt.",
  revokedHidden:
    "Die Einwilligung wurde widerrufen. Avatare und Stimmen der Person werden gesperrt, und {count}-Videos in der Bibliothek, in denen die Person zu sehen ist, werden den Lernenden verborgen, bis Sie diese löschen oder ersetzen.",
  providers: {
    heygen: "HeyGen",
    synthesia: "Synthesia",
    liveavatar: "LiveAvatar",
    mistral: "Mistral (gespeicherte Stimme)",
    library: "Medienbibliothek (Aufzeichnung)",
  },
  deleteAtProvider: "Löschen unter {provider}",
  deleteAtProviderConfirm:
    "Soll „{name}“ auch bei {provider} gelöscht werden? Dort kann es danach nicht mehr verwendet werden. Die Einwilligungsaufzeichnung bleibt als Nachweis erhalten.",
  deleteAtProviderQueued: "Wird unter {provider} gelöscht.",
  deleteAtProviderUnsupported:
    "{provider} kann es über seine API nicht löschen; es bleibt in Ihrem {provider}-Konto, bis Sie es dort entfernen.",
  deletions: {
    title: "Bei den Anbietern gelöscht",
    intro:
      "Was Sie hier löschen, wird auch bei HeyGen, Synthesia, LiveAvatar und Mistral gelöscht – unter Verwendung des Schlüssels Ihrer Organisation, soweit deren API dies zulässt. Fehlgeschlagene Löschvorgänge werden automatisch erneut versucht; danach können Sie es hier erneut versuchen.",
    none: "Bei den Anbietern wurde noch nichts gelöscht.",
    retry: "Bitte versuchen Sie es erneut.",
    statuses: {
      queued: "Wird gelöscht",
      done: "Gelöscht",
      failed: "Fehlgeschlagen",
      not_supported: "Löschen Sie es dort in Ihrem Konto.",
    },
    kinds: {
      video: "Video",
      translation: "Übersetzung",
      dubbing: "Synchronisation",
      asset: "Hochgeladene Datei",
      avatar: "Avatar",
      voice: "Stimme",
      context: "Live-Avatar-Kontext",
    },
    reasons: {
      video_deleted: "Video gelöscht",
      presentation_deleted: "Präsentation gelöscht",
      live_tutor_off: "Live-Tutor deaktiviert",
      likeness_deleted: "Avatar oder Stimme gelöscht",
      person_erased: "Abgebildete Person entfernt",
      organisation_erased: "Organisation gelöscht",
      avatar_context_unused: "Nicht mehr erforderlich: Der Live-Avatar läuft über unsere Server",
    },
    notSupportedHint:
      "{provider} bietet keine API-Methode zum Löschen. Löschen Sie es daher in Ihrem {provider}-Konto.",
    errors: {
      not_connected:
        "{provider} ist nicht mehr verbunden. Verbinden Sie es auf dieser Seite wieder und versuchen Sie es dann erneut.",
      key_refused:
        "{provider} akzeptiert den gespeicherten Schlüssel nicht mehr. Speichern Sie auf dieser Seite einen neuen Schlüssel und versuchen Sie es dann erneut.",
      not_deletable: "{provider} kann dies nicht über seine API löschen. Löschen Sie es in Ihrem {provider}-Konto.",
      provider_refused: "{provider} hat die Löschung abgelehnt.",
      detail: "Antwort von {provider}: {detail}",
    },
  },
  missing: "Keine Einwilligung erfasst",
  blockedRevoked: "Einwilligung widerrufen",
  blockedHint:
    "Eine Administratorin oder ein Administrator erfasst die Einwilligung der abgebildeten Person unter Verwalten → Integrationen → KI.",
} satisfies Widen<typeof en>;

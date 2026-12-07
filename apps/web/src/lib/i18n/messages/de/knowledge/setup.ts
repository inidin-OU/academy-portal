// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../../en/knowledge/setup";
import type { Widen } from "../../../types";

export default {
  title: "Wissensquellen",
  settingsFold: "Aktiviert: Wer darf die Funktion nutzen, Einschränkungen, Hinweise",
  subtitle:
    "Binden Sie File-Server, SharePoint, S3 und andere Quellen an. Dokumente werden gelesen und katalogisiert; das Portal behält nur, was es daraus ableitet, nie die Originale.",
  off: "Die Plattform hat sie für Ihre Organisation noch nicht freigegeben. Bitten Sie die Administratoren der Plattform darum.",
  offTitle: "Wissensquellen sind nicht freigegeben",
  offWhat:
    "Mit Wissensquellen liest die Academy die Dokumente Ihrer Organisation (File-Server, SharePoint und OneDrive, Confluence, Google Drive, S3), übernimmt ihre Berechtigungen, und Trainer entwerfen daraus Kurse; Personen können danach fragen.",
  settings: {
    offTitle: "Wissensquellen sind ausgeschaltet",
    allowedHint:
      "Die Plattform hat Wissensquellen für Ihre Organisation freigegeben. Schalten Sie sie ein, um Connectoren und Quellen anzulegen. Es gelten diese Grenzen:",
    switchOn: "Wissensquellen einschalten",
    onTitle: "Wissensquellen sind eingeschaltet",
    limitsHint: "Was Ihre Organisation belegt, und ihre Grenzen (legt die Plattform fest).",
    switchOff: "Ausschalten",
    switchOffConfirm:
      "Wissensquellen ausschalten? Connectoren werden abgewiesen; was verarbeitet wurde, bleibt, bis Sie es löschen.",
    documents: "Dokumente",
    storage: "Speicher",
    fileReads: "Heute gelesene Dateien",
  },
  kitTopics: {
    title: "Themen der Kursfabrik",
    none: "Keine gewählt: Jedes interne Thema der Kursfabrik liest diese Quelle, kein Thema für öffentliche Kurse.",
    chosen:
      "Nur die gewählten Themen lesen diese Quelle. In einem Thema für öffentliche Kurse dürfen Dokumente zitiert werden, die als eigenes Material oder dauerhaft lizenziert eingebunden sind; alles andere wird in eigenen Worten erklärt.",
    empty: "Die Kursfabrik hat noch keine Themen.",
    path: {
      org_internal: "intern",
      org_public: "öffentliche Kurse",
    },
  },
  uploads: {
    copyProtectedConfirm: "Nutzungsrechte bestätigen und erneut senden",
    pageTitle: "Dateien hochladen",
    pageIntro:
      "Bring eigenes Material in das Wissen deiner Organisation: einzelne Dateien oder einen ganzen Ordner. Jede Datei wird geprüft, eingelesen und danach gelöscht; nur der eingelesene Text bleibt.",
    off: "Wissensquellen sind für deine Organisation nicht eingeschaltet. Frag die Administration.",
    title: "Dateien hochladen",
    introAdmin:
      "Dateien oder ein ganzer Ordner kommen in den gewählten Upload-Bereich. Jede Datei wird auf Schadcode und aktive Inhalte geprüft, eingelesen und gleich danach gelöscht; der eingelesene Text wird wie jedes Dokument ausgewertet.",
    introTrainer:
      "Dateien oder ein ganzer Ordner kommen in den gewählten Upload-Bereich. Jede Datei wird auf Schadcode und aktive Inhalte geprüft, eingelesen und gleich danach gelöscht. Der eingelesene Text wartet auf die Administration: Er wird erst nach der Freigabe genutzt und gelöscht, wenn innerhalb von {days} Tagen niemand entscheidet. Du bekommst in jedem Fall eine E-Mail.",
    area: "Upload-Bereich",
    rights: "Was ist das für Material?",
    origin: {
      licensed_analysis: "Nur zur Auswertung – wird nach Freigabe gelöscht",
      own: "Dauerhaft – eigenes Material",
      licensed_permanent: "Dauerhaft – Lizenz erlaubt dauerhafte Speicherung",
    },
    originShort: {
      licensed_analysis: "Nur Auswertung",
      own: "Eigen",
      licensed_permanent: "Lizenziert",
    },
    originHint: {
      licensed_analysis:
        "Für Material, das du nur auswerten darfst, etwa ein gekauftes Buch oder eine Norm. Der Text wird spätestens nach {days} Tagen gelöscht.",
      own: "Eigenes Material deiner Organisation. Der Text bleibt, bis du ihn löschst oder eine neue Version hochlädst.",
      licensed_permanent:
        "Lizenziertes Material, dessen Lizenz dauerhafte Speicherung und Auswertung erlaubt. Der Text bleibt, bis du ihn löschst; gib an, was die Lizenz belegt.",
    },
    proof: "Lizenznachweis",
    proofHint: "In Worten, etwa der Vertrag mit Nummer und Datum oder wo die Lizenz das sagt.",
    declaration:
      "Wir bestätigen, dass dieses Material uns gehört oder dass wir eine Lizenz zur dauerhaften Speicherung und Auswertung haben. Die Verantwortung dafür liegt bei uns.",
    notice:
      "Hochgeladene Dateien werden nie behalten: Jede wird gleich nach dem Einlesen gelöscht. Personenbezogene Daten, Schadcode und aktive Inhalte (Makros, Skripte) werden nicht übernommen.",
    chooseFiles: "Dateien wählen",
    chooseFolder: "Ordner wählen",
    start: "{count, plural, one {# Datei hochladen} other {# Dateien hochladen}}",
    sending: "Wird hochgeladen …",
    clear: "Liste leeren",
    summary: "{done} von {total} gesendet, {refused} abgelehnt",
    waiting: "Wartet",
    held: "Wartet auf die Administration",
    all: "Hochgeladene Dateien",
    mine: "Meine Uploads",
    keepNotice:
      "Eigenes und dauerhaft lizenziertes Material bleibt, bis es hier gelöscht wird; Material nur zur Auswertung wird spätestens nach {days} Tagen gelöscht. Löschen entfernt sofort alles, was aus der Datei gelesen wurde; Sicherungsstände laufen nach den Zusagen des gebuchten Sicherungsdienstes aus.",
    none: "Noch nichts hochgeladen.",
    deleteConfirm: "„{name}“ und alles daraus Gelesene löschen?",
    heldUntil: "wartet bis {date}",
    deletedOn: "wird am {date} gelöscht",
    heldTitle: "Uploads, die auf eine Entscheidung warten",
    heldIntro:
      "Uploads von Trainern werden eingelesen, aber erst genutzt, wenn die Administration sie freigibt. Sieh dir den eingelesenen Text an und gib frei oder lehne ab; unentschiedene Uploads werden nach {days} Tagen gelöscht. Der Trainer erfährt es per E-Mail.",
    heldNone: "Keine Uploads warten auf eine Entscheidung.",
    look: "Ansehen und entscheiden",
    more: "Es folgen weitere Abschnitte; das sind die ersten.",
    note: "Notiz (optional, fürs Protokoll)",
    approve: "Freigeben",
    reject: "Ablehnen und löschen",
    noAreas: "Es gibt noch keinen Upload-Bereich. Bitte die Administration, einen anzulegen.",
    noAreasAdmin: "Erstellen Sie zunächst unter „Upload-Bereiche“ einen Upload-Bereich.",
    parts: {
      upload: "Hochladen",
      held: "Warten auf Freigabe",
    },
    areas: {
      title: "Upload-Bereiche",
      intro:
        "Ein Upload-Bereich ist ein Ort für hochgeladene Dateien mit eigener Zielgruppe: alle in der Organisation oder ausgewählte Klassen.",
      add: "Upload-Bereich anlegen",
      name: "Name",
      nameHint: "z. B. Prozesse, Security-Schulung, Richtlinien",
      classes: "{count, plural, one {# Klasse} other {# Klassen}}",
      documents: "{count, plural, one {# Dokument} other {# Dokumente}}",
      deleteConfirm: "Den Upload-Bereich „{name}“ und alles aus seinen Dateien Gelesene löschen?",
    },
  },
  tabs: {
    privacy: "Datenschutz",
    uploads: "Uploads",
    connectors: "Connectoren",
    sources: "Quellen",
    documents: "Dokumente",
    review: "Prüfen",
    topics: "Themen",
    access: "Zugriffsbereiche",
  },
  common: {
    save: "Speichern",
    saving: "Wird gespeichert …",
    cancel: "Abbrechen",
    delete: "Löschen",
    edit: "Bearbeiten",
    close: "Schließen",
    loading: "Wird geladen …",
    choose: "Auswählen …",
    onePerLine: "Eins pro Zeile.",
    previous: "Zurück",
    next: "Weiter",
  },
  connectors: {
    intro:
      "Ein Connector ist der Verbindungspunkt zu einer Art von Quelle. Betreiben Sie ihn dort, wo Ihre Quellen sind (File-Server, interne Systeme), oder lassen Sie das Portal ihn für Cloud-Quellen betreiben. Beides funktioniert gleich.",
    empty: "Noch keine Connectoren.",
    add: "Connector hinzufügen",
    kind: "Art",
    other: "Anderer Connector",
    otherHint:
      "Einer, der hier nicht aufgeführt ist, z. B. von Ihrem Team gebaut; er beschreibt sich beim Verbinden selbst.",
    otherType: "Seine Kennung (wie in seinem Manifest)",
    mode: "Wo er läuft",
    modeCustomer: "Bei Ihrer Organisation",
    modeCustomerHint:
      "Zugangsdaten bleiben beim Connector; er verbindet sich nur nach außen zum Portal. Nötig für File-Server und interne Systeme.",
    modeHosted: "Vom Portal betrieben",
    modeHostedHint:
      "Nichts zu installieren. Zugangsdaten werden mit dem Schlüssel Ihrer Organisation verschlüsselt gespeichert.",
    hostedUnavailable: "Für diesen Connector oder auf diesem Portal nicht verfügbar.",
    name: "Name",
    create: "Hinzufügen",
    online: "Online",
    offline: "Offline",
    revoked: "Gesperrt",
    missing: "{count, plural, one {# Einstellung fehlt} other {# Einstellungen fehlen}}",
    missingList: "Es fehlt: {fields}.",
    lastSeen: "Zuletzt gesehen {time}",
    neverSeen: "Noch nicht verbunden",
    version: "Version {version}",
    host: "auf {host}",
    sources: "{count, plural, =0 {Keine Quellen} one {# Quelle} other {# Quellen}}",
    tokenTitle: "Connector-Token",
    tokenOnce:
      "Wird nur jetzt angezeigt. Der Connector meldet sich damit an; geht es verloren, erstellen Sie ein neues.",
    copy: "Kopieren",
    copied: "Kopiert",
    tokenDone: "Fertig",
    runDocker: "Als Container starten (Freigabe oder Ordner schreibgeschützt eingebunden):",
    runNode:
      "Oder seine einzelne Datei mit Node.js 26 oder neuer und diesen Einstellungen ausführen: {env}. Siehe docs/connectors.md.",
    localField: "Wird beim Connector gesetzt ({env}).",
    localSet: "Beim Connector gesetzt",
    localMissing: "Beim Connector nicht gesetzt",
    secretSet: "Gesetzt. Leer lassen, um ihn zu behalten.",
    settings: "Einstellungen",
    saved: "Einstellungen gespeichert.",
    test: "Testen",
    testing: "Wird getestet …",
    testOk: "Funktioniert: {account}",
    renew: "Neues Token",
    renewConfirm:
      "Neues Token erstellen? Das alte funktioniert sofort nicht mehr; starten Sie den Connector mit dem neuen neu.",
    revoke: "Sperren",
    revokeConfirm: "Connector sperren? Er wird getrennt und kann sich erst mit einem neuen Token wieder anmelden.",
    removeConfirm: "{name} löschen? Seine Quellen und alles daraus Abgeleitete werden ebenfalls gelöscht.",
  },
  sources: {
    intro:
      "Eine Quelle ist das, was ein Connector liest: ein Ordner, eine Dokumentbibliothek, ein Bucket. Legen Sie fest, was hineinkommt, für wen und wie oft abgeglichen wird.",
    empty: "Noch keine Quellen.",
    add: "Quelle hinzufügen",
    needsConnector:
      "Fügen Sie zuerst einen Connector hinzu; ein Connector bei Ihrer Organisation muss sich einmal verbunden haben.",
    connector: "Connector",
    name: "Name",
    browseOffline: "Ordner lassen sich live wählen, sobald der Connector online ist.",
    contentPolicy: "Was die Quelle verlässt",
    policy: {
      files_allowed: "Dateien erlaubt",
      markdown_only: "Nur Text",
    },
    policyHint: {
      files_allowed: "Das Portal liest PDF- und Office-Dateien selbst und verwirft sie direkt danach.",
      markdown_only:
        "Dateien werden neben dem Connector gelesen (mit einem Dokumentenleser dort); nur ihr Text erreicht das Portal.",
    },
    audience: "Für wen",
    audienceAll: "Die ganze Organisation",
    audienceClasses: "Ausgewählte Klassen",
    noClasses: "Es gibt noch keine Klassen.",
    interval: "Abgleich",
    everyHours: "{hours, plural, one {stündlich} =24 {täglich} =168 {wöchentlich} other {alle # Stunden}}",
    paused: "Pausiert",
    pause: "Pausieren",
    resume: "Fortsetzen",
    sync: "Jetzt abgleichen",
    syncAsked: "Der Connector gleicht sie jetzt ab.",
    fullSync: "Vollständig neu abgleichen",
    fullSyncHint:
      "Liest die ganze Quelle erneut, nicht nur Änderungen – etwa nachdem ein Dateifilter erweitert wurde. Unveränderte Dokumente werden nicht neu analysiert.",
    fullSyncAsked: "Der Connector liest die ganze Quelle jetzt erneut.",
    lastSync: "Abgeglichen {time}",
    neverSynced: "Noch nicht abgeglichen",
    documents: "{count, plural, one {# Dokument} other {# Dokumente}}",
    run: {
      ok: "Letzter Abgleich in Ordnung",
      partial: "Letzter Abgleich teilweise fehlgeschlagen",
      failed: "Letzter Abgleich fehlgeschlagen",
    },
    runErrors: "{count, plural, one {# Problem} other {# Probleme}} beim letzten Abgleich",
    removeConfirm: "{name} löschen? Alles daraus Abgeleitete wird gelöscht; die Quelle selbst bleibt unberührt.",
  },
} satisfies Widen<typeof en>;

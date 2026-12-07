// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../../en/knowledge/documents";
import type { Widen } from "../../../types";

export default {
  browse: {
    open: "Durchsuchen …",
    title: "Pfad",
    top: "Oben",
    enter: "Öffnen",
    choose: "Wählen",
    chooseHere: "Diesen Ordner wählen",
    empty: "Hier gibt es keine Ordner.",
  },
  documents: {
    intro:
      "Was die Analyse in jedem Dokument gefunden hat. Gespeichert werden nur Abschnitte, Zusammenfassung und Kategorien; das Original bleibt in seiner Quelle.",
    empty: "Noch keine Dokumente.",
    source: "Quelle",
    allSources: "Alle Quellen",
    statusLabel: "Status",
    allStatuses: "Alle Status",
    allTopics: "Alle Themen",
    allTypes: "Alle Typen",
    search: "Titel durchsuchen",
    title: "Dokument",
    type: "Typ",
    topics: "Themen",
    page: "Seite {page} von {pages}",
    total: "{count, plural, one {# Dokument} other {# Dokumente}}",
    status: {
      awaiting_content: "Wartet auf Inhalt",
      pending: "Wartet auf Analyse",
      processing: "Wird gelesen",
      quarantined: "Wartet auf Freigabe",
      ready: "Bereit",
      review: "Zu prüfen",
      excluded: "Ausgelassen",
      skipped: "Übersprungen",
      failed: "Fehlgeschlagen",
    },
    analysing: "Wird analysiert",
    queued: "In der Warteschlange für die Analyse.",
    stage: {
      analysing: "Analyse: liest den Anfang und ordnet das Dokument ein.",
      people: "Entfernt die Personen, die es nennt.",
      structure: "Beschreibt den Aufbau, ohne die Personen darin.",
    },
    now: {
      awaiting_content: "Wartet auf den Inhalt: Die nächste Synchronisierung der Quelle bringt ihn.",
      pending: "In der Warteschlange für die Analyse.",
      processing: "Wird gerade gelesen.",
      quarantined: "Wartet darauf, dass ein Administrator die Datei freigibt.",
      ready: "Erledigt: Suche, Kurse und der Wissens-Bot nutzen es.",
      readySearchOnly:
        "Erledigt: Nur die Suche und der Wissens-Bot nutzen es. Ein Treffer zeigt den Abschnitt mit den Namen, live aus der Quelle gelesen, für Personen, die das Original dort lesen dürfen.",
      review: "Wartet auf dich: Gib es frei oder lass es aus.",
      excluded: "Ausgelassen: Suche, Kurse und der Bot nutzen es nicht.",
      skipped: "Nicht übernommen.",
      failed: "Fehlgeschlagen.",
    },
    why: {
      confidential:
        "Die Analyse hat es als vertraulich eingestuft (Verträge, Finanzen, Sicherheitsdetails und Ähnliches): Gib es für die Zielgruppe seiner Quelle frei oder lass es aus.",
      restricted:
        "Es hat in seiner Quelle eigene Berechtigungen, die der Connector nicht melden kann: Gib es für die Zielgruppe seiner Quelle frei oder lass es aus.",
    },
    showDetails: "Details anzeigen",
    hideDetails: "Details ausblenden",
    handling: {
      title: "Behandlung",
      intro:
        "Wie das Portal dieses Dokument ab jetzt behandelt. Außer bei „Künftig überspringen“ wird es nach einer Änderung neu analysiert.",
      auto: "Automatisch",
      autoHint:
        "Die Regeln entscheiden: Ein Dokument über Personen wird ausgelassen, eines, das Personen nennt, verliert sie, besondere Kategorien werden ganz entfernt.",
      skip: "Künftig überspringen",
      skipHint:
        "Ausgelassen und nicht erneut analysiert, auch wenn es sich in der Quelle ändert. Wird von selbst angehakt, wenn die Regeln ein Dokument auslassen.",
      force: "Verarbeitung erzwingen",
      forceHint:
        "Wird nie wegen seiner Personen ausgelassen: Sie werden aus jedem Abschnitt entfernt (Namen, E-Mail-Adressen, Telefonnummern …), Abschnitte zu Gesundheit, Weltanschauung und Ähnlichem werden weiterhin ganz entfernt, und das Dokument liefert ein Ergebnis.",
      search_only: "Nur suchen",
      search_onlyHint:
        "Wird wie bei „Verarbeitung erzwingen“ verarbeitet, aber nur von der Suche und dem Wissens-Bot genutzt, nie von Kursen oder dem Mentor. Ein Treffer zeigt den Abschnitt mit den echten Namen, live aus der Quelle gelesen, für Personen, die das Original dort lesen dürfen.",
      byRules:
        "Von selbst gesetzt: Die Regeln haben dieses Dokument ausgelassen. Wähle eine andere Behandlung, damit es erneut gelesen wird.",
      skipNote:
        "Es wird ab jetzt übersprungen, auch wenn es sich in der Quelle ändert. Wähle unter Behandlung eine andere Option, damit es erneut gelesen wird.",
      skipConfirm:
        "Dieses Dokument künftig überspringen? Seine Abschnitte werden gelöscht, und es wird nicht erneut analysiert, bis du etwas anderes wählst.",
      searchOnlyConfirm:
        "Nur suchen: Personen, die das Original in seiner Quelle lesen dürfen, sehen seine Abschnitte mit den echten Namen in der Suche und beim Wissens-Bot. Deine Organisation entscheidet, dass das für dieses Dokument richtig ist. Fortfahren?",
    },
    peopleRemoved: "Personendaten entfernt: {kinds}. Der fachliche Inhalt bleibt.",
    oldRule:
      "Wurde nach der früheren Regel ausgelassen, die jedes Dokument ausschloss, in dem eine Person namentlich genannt wurde. Lesen Sie es erneut, um die aktuelle Regel anzuwenden: „Erneut analysieren“ für ein Dokument eines Konnektors oder laden Sie es erneut hoch.",
    removedKind: {
      names: "{count, plural, one {# Name} other {# Namen}}",
      cells: "{count, plural, one {# Tabellenzelle} other {# Tabellenzellen}}",
      emails: "{count, plural, one {# E-Mail-Adresse} other {# E-Mail-Adressen}}",
      phones: "{count, plural, one {# Telefonnummer} other {# Telefonnummern}}",
      ibans: "{count, plural, one {# IBAN} other {# IBANs}}",
      logins: "{count, plural, one {# Benutzername} other {# Benutzernamen}}",
      special:
        "{count, plural, one {# Passage zu Gesundheit, Glauben o. Ä.} other {# Passagen zu Gesundheit, Glauben o. Ä.}}",
    },
    cutPassages:
      "{count, plural, one {# Passage} other {# Passagen}} über der Grenze je Dokument wurden nicht übernommen.",
    cut: {
      limit_storage:
        "Teilweise eingelesen: {count, plural, one {# Passage} other {# Passagen}} über dem Speicher der Organisation {count, plural, one {wurde} other {wurden}} nicht übernommen. Ein Speicher-Add-on schafft Platz.",
      limit_rows:
        "Teilweise eingelesen: {count, plural, one {# Zeile} other {# Zeilen}} über den Zeilen je Blatt, die die Plattform liest, {count, plural, one {wurde} other {wurden}} nicht übernommen.",
      limit_pages:
        "Teilweise eingelesen: {count, plural, one {# Passage} other {# Passagen}} über den Seiten je Datei, die die Plattform liest, {count, plural, one {wurde} other {wurden}} nicht übernommen.",
    },
    partial: "Teilweise eingelesen",
    copyProtected: "Kopiergeschützt",
    copyProtectedHint:
      "Eine PDF mit Kopierschutz, gelesen, nachdem Ihre Organisation ihre Rechte am Inhalt bestätigt hat.",
    copyProtectedConfirm: "Nutzungsrechte bestätigen und lesen",
    copyProtectedQuestion:
      "Darf Ihre Organisation den Inhalt von „{title}“ für ihr Wissen nutzen, obwohl die PDF kopiergeschützt ist? Weil sie verschlüsselt ist, lässt sie sich nicht auf Skripte oder andere aktive Inhalte prüfen. Ihre Bestätigung wird mit Ihrem Namen festgehalten.",
    gapPages: "Auf den Seiten {pages}.",
    gap: {
      reader_partial:
        "Der Dokumentenleser hat nur einen Teil des Dokuments verarbeitet: Einige Seiten oder Teile fehlen (Fehler: {count}).",
      ocr_failed:
        "Die Texterkennung (OCR) ist bei einem Teil davon fehlgeschlagen: Der Text dieser Seiten fehlt (Fehler: {count}).",
      pictures_unread:
        "Nicht gelesene Bilder: {count}. Die maximale Anzahl an Bildern pro Dokument wurde überschritten, die Bilder sind nicht beschreibbar oder es wurde keine Bildbeschreibung festgelegt. Kleine Symbole und Bilder, die sich immer wiederholen (etwa ein Logo auf jeder Folie), werden nicht gezählt.",
      pages_without_text: "Seiten ohne Text: {count}. Leer oder ein Scan, den die Texterkennung nicht lesen konnte.",
      pages_unknown: "Die Seitenzahl ist unbekannt, daher lässt sich nicht überprüfen, ob alle Seiten erfasst wurden.",
      notes_unread: "Folien, deren Sprechernotizen nicht gelesen werden konnten: {count}.",
      formulas_without_value:
        "Zellen mit einer Formel, aber ohne gespeichertes Ergebnis: {count}. Die Academy berechnet keine Formeln: Öffnen Sie die Datei in ihrem Programm, speichern Sie sie und senden Sie sie erneut.",
    },
    progress: {
      bytes: "{done} von {total} gelesen",
      bytesSoFar: "{done} bisher gelesen",
      rows: "Zeilen {done} von {total}",
      rowsSoFar: "{done} Zeilen bisher",
      pages: "Seite {done} von {total}",
      pagesSoFar: "{done} Seiten bisher",
    },
    structureOnly:
      "Ein Dokument über Personen: Gespeichert ist nur sein Aufbau (welche Teile und Felder es hat und was sie bedeuten), keine Werte und keine Personen.",
    reason: {
      review_required:
        "Wartet auf euer Prüfmodell: Im Schutzmodus werden Dokumente nur über dieses gelesen. Richte es unter Datenschutz ein.",
      review_changed:
        "Wartet: Adresse oder Zertifikat eures Prüfmodells haben sich seit der Bestätigung geändert. Bestätige es unter Datenschutz erneut.",
      review_failed:
        "Wartet: Euer Prüfmodell ist nicht erreichbar. Kein anderes Modell liest an seiner Stelle; es wird gleich erneut versucht.",
      review_managed_changed:
        "Wartet: Der Server des Prüfmodells, das die Plattform für euch hostet, hat sich geändert. Die Plattform prüft das; solange könnt ihr es unter Datenschutz ausschalten und euer eigenes nutzen.",
      review_managed_failed:
        "Wartet: Das Prüfmodell, das die Plattform für euch hostet, ist nicht erreichbar. Kein anderes Modell liest an seiner Stelle; es wird gleich erneut versucht.",
      protection_review:
        "Schutzmodus: Nur der Aufbau wurde behalten; eine Person gibt ihn frei, bevor er genutzt wird.",
      review_expired:
        "Hat sieben Tage auf die Analyse gewartet: Sein Text wurde gelöscht. Beim nächsten Abgleich der Quelle wird es neu gelesen.",
      structure_leak:
        "Die Beschreibung des Aufbaus scheint einen Wert aus dem Original zu wiederholen. Prüfe sie, bevor sie genutzt wird.",
      structure_unrecognised:
        "Ausgelassen: ein Dokument über Personen, dessen Aufbau nicht sicher erkannt wurde. Weder sein Text noch eine Beschreibung werden gespeichert.",
      people_partial:
        "Personendaten wurden entfernt, aber das Dokument ist länger, als die Suche nach ihnen reichte. Prüfe es, bevor es genutzt wird.",
      personal_data:
        "Ausgelassen: Es handelt von Personen (Bewerbung, Personalakte, Beurteilung o. Ä.). Weder sein Text noch eine Zusammenfassung werden gespeichert.",
      excluded_by_admin: "Von einem Administrator ausgelassen.",
      skipped_by_admin:
        "Von einem Administrator übersprungen: Es wird nicht erneut analysiert, auch wenn es sich in der Quelle ändert.",
      content_type_unsupported: "Diese Art von Inhalt wird noch nicht verarbeitet.",
      file_type_unsupported: "Dieser Dateityp kann nicht gelesen werden.",
      file_type_mismatch: "Der Inhalt der Datei passt nicht zu ihrem Namen; sie wurde nicht gelesen.",
      table_unreadable:
        "Die Tabelle konnte nicht gelesen werden: Ihr Inhalt ist kein gültiges Arbeitsblatt (oder es wird ein Dokumenttyp deklariert).",
      table_reader_failed:
        "Der Tabellenleser der Plattform ist bei dieser Datei mit einem Fehler abgebrochen; an der Datei selbst liegt es nicht. Der Betreiber der Plattform sieht die Ursache im Protokoll.",
      table_too_large:
        "Die Tabelle ist zu groß, um sie im verfügbaren Arbeitsspeicher und innerhalb der vorgegebenen Zeit zu verarbeiten.",
      unpacked_too_large: "Die Datei entpackt sich zu mehr, als die Plattform erlaubt; sie wurde nicht gelesen.",
      image_too_large: "Das Bild hat mehr Pixel, als die Plattform erlaubt; es wurde nicht gelesen.",
      active_content:
        "Die Datei enthält etwas, das ausgeführt oder gestartet wird (Makros, Skripte, eingebettete Programme); sie wurde nicht gelesen.",
      malware_found: "Der Virenscanner hat Schadcode in der Datei gefunden. Sie wurde ungelesen gelöscht.",
      scanner_unavailable: "Der Virenscanner war nicht erreichbar; die Datei wird beim nächsten Abgleich gelesen.",
      no_speech_recognition:
        "Die Organisation hat keine eigene Spracherkennung verbunden, daher wurde die Aufnahme nicht abgehört. Verbinde eine unter Integrationen → KI.",
      media_too_long: "Die Aufnahme ist länger, als die Plattform erlaubt; sie wurde nicht gelesen.",
      instructions_suspected:
        "Der Text scheint einer KI Anweisungen zu geben oder enthält unsichtbaren Text. Prüfe ihn, bevor er genutzt wird.",
      unreadable: "Die Datei konnte nicht gelesen werden.",
      encrypted:
        "Die Datei ist verschlüsselt oder passwortgeschützt und konnte daher nicht gelesen werden. Speichern Sie sie bitte ungeschützt und laden Sie sie erneut hoch.",
      ocr_failed: "Die Texterkennung (OCR) ist bei dieser Datei fehlgeschlagen, daher wurde nichts davon eingelesen.",
      reader_unavailable: "Der Dokumentenleser war nicht erreichbar; beim nächsten Abgleich wird es erneut gelesen.",
      empty: "Das Dokument enthält keinen Text.",
      refused: "Die Analyse wurde abgelehnt.",
      bad_analysis: "Die Analyse lieferte kein brauchbares Ergebnis.",
      analysis_failed: "Die Analyse ist fehlgeschlagen.",
      analysis_retrying: "Ein Analyseversuch ist fehlgeschlagen; die Analyse wird in einigen Minuten erneut versucht.",
      analysis_timeout_retrying:
        "Das Sprachmodell hat zu lange nicht geantwortet; die Analyse wird in einigen Minuten erneut versucht.",
      analysis_timeout:
        "Die Analyse ist wiederholt in die Zeitgrenze gelaufen und wurde aufgegeben. Prüfe das Prüfmodell bzw. Sprachmodell und lass das Dokument dann neu analysieren.",
      budget_exhausted: "Das heutige KI-Budget der Organisation ist aufgebraucht; die Analyse geht morgen weiter.",
      ai_not_connected:
        "Wartet auf ein Sprachmodell: Die Analyse beginnt, sobald ein Administrator unter Integrationen eines verbindet.",
      not_delivered:
        "Der Connector konnte es nicht liefern (siehe letzter Abgleich der Quelle); es wird wieder angefordert, wenn es sich ändert, oder lassen Sie es neu analysieren.",
      limit_documents:
        "Die Dokumentengrenze Ihrer Organisation ist erreicht; es wird bei einem späteren Abgleich übernommen, sobald Platz ist.",
      limit_storage:
        "Die Speichergrenze Ihrer Organisation ist erreicht; es wird bei einem späteren Abgleich übernommen, sobald Platz ist.",
      limit_file_reads:
        "Die Dateien, die heute gelesen werden können, sind aufgebraucht; es wird bei einem späteren Abgleich gelesen.",
      copy_protected:
        "Die PDF ist verschlüsselt und sperrt womöglich nur das Kopieren. Auf Skripte und andere aktive Inhalte lässt sie sich nicht prüfen, weil sie verschlüsselt ist. Sie wird gelesen, sobald eine Administratorin oder ein Administrator bestätigt, dass Ihre Organisation ihren Inhalt nutzen darf (ein Upload: sobald er mit dieser Bestätigung erneut hochgeladen wird); braucht sie ein Passwort zum Öffnen, bleibt sie draußen.",
    },
    types: {
      policy: "Richtlinie",
      process: "Prozess",
      guide: "Anleitung",
      product: "Produkt",
      faq: "FAQ",
      onboarding: "Onboarding",
      training: "Schulung",
      minutes: "Protokoll",
      template: "Vorlage",
      other: "Sonstiges",
    },
    value: {
      high: "Hoch",
      medium: "Mittel",
      low: "Gering",
      none: "Keiner",
    },
    sensitivityLevel: {
      internal: "Intern",
      confidential: "Vertraulich",
      personal: "Personenbezogen",
    },
    noSummary: "Keine Zusammenfassung.",
    trainingValue: "Schulungswert",
    sensitivity: "Vertraulichkeit",
    restricted: "Berechtigungen",
    restrictedYes: "Hat in der Quelle eigene Berechtigungen",
    department: "Abteilung",
    validity: "Gültig",
    version: "Version",
    validityProposed:
      "Von der KI gelesen, aber noch nicht bestätigt: Ohne Ihre Bestätigung hat dies keine Auswirkungen.",
    validityConfirmed: "Bestätigt",
    validityEdit: "Version und Gültigkeit bestätigen",
    validityFrom: "Gültig ab",
    validityUntil: "Gültig bis",
    validityVersion: "Version",
    validityConfirm: "Bestätigen",
    validityCancel: "Abbrechen",
    language: "Sprache",
    passages: "Abschnitte",
    duplicate: "Duplikat",
    duplicateYes: "Derselbe Text steht in einem anderen Dokument",
    nearDuplicate: "Fast gleich",
    nearDuplicateOf: "Fast derselbe Text wie „{title}“",
    readers: "Leser (laut Quelle)",
    labels: "Labels",
    accessUnknown: "Von der Quelle nicht angegeben: Es gilt die Zielgruppe der Quelle",
    modified: "Geändert",
    analysed: "Analysiert",
    original: "Original",
    release: "Freigeben",
    exclude: "Auslassen",
    excludeConfirm: "Dieses Dokument auslassen? Seine Abschnitte werden gelöscht.",
    reanalyse: "Neu analysieren",
    reread: "Neu einlesen",
    rereadConfirm:
      "Dieses Dokument von vorn neu aus seiner Quelle einlesen? Was gerade dafür läuft, wird abgebrochen, und es wird neu analysiert (mit der KI deiner Organisation).",
    viewOriginal: "Original ansehen",
  },
  review: {
    intro:
      "Vertrauliche Dokumente und solche mit eigenen Berechtigungen in ihrer Quelle warten hier. Geben Sie sie für die Zielgruppe ihrer Quelle frei oder lassen Sie sie aus.",
    empty: "Nichts zu prüfen.",
  },
  topics: {
    intro:
      "Die Analyse schlägt eine Themenstruktur vor. Bearbeiten Sie sie und bestätigen Sie sie dann: Bestätigte Themen werden zu Kompetenzen Ihrer Organisation, die Lektionen und Lernpfade nutzen, und die Dokumente werden ihnen zugeordnet.",
    proposedTitle: "Vorgeschlagen",
    proposedIntro: "Vorschläge umbenennen, verschachteln, zusammenführen oder löschen, dann bestätigen.",
    noProposals: "Keine Vorschläge.",
    confirmedTitle: "Bestätigt",
    noConfirmed: "Noch keine bestätigten Themen.",
    confirm: "Alle bestätigen",
    confirmed:
      "{count, plural, one {# Thema bestätigt} other {# Themen bestätigt}}. Die Dokumente werden ihnen zugeordnet.",
    propose: "Neu vorschlagen",
    proposalAsked: "Aus den bisher analysierten Dokumenten wird ein Vorschlag erstellt.",
    proposing: "Eine Themenstruktur wird vorgeschlagen …",
    filing: "Die Dokumente werden den bestätigten Themen zugeordnet …",
    documents: "{count, plural, =0 {keine Dokumente} one {# Dokument} other {# Dokumente}}",
    name: "Name",
    parent: "Unter",
    noParent: "Oberste Ebene",
    mergeInto: "Zusammenführen mit",
    merge: "Zusammenführen",
    deleteConfirm: "Thema {name} löschen? Seine Dokumente bleiben.",
    add: "Neues Thema",
    addButton: "Hinzufügen",
  },
  map: {
    title: "Wissenslandkarte",
    totals:
      "{documents, plural, one {# Dokument} other {# Dokumente}}: {ready} bereit, {review} zu prüfen, {excluded} ausgelassen",
    usage: "KI in diesem Monat: {tokens} Tokens in {calls} Aufrufen",
    documents: "{count, plural, one {# Dokument} other {# Dokumente}}",
    highValue: "{count} mit hohem Schulungswert",
    review: "{count} zu prüfen",
    conflicts: "{count, plural, one {# Widerspruch} other {# Widersprüche}} zwischen Dokumenten",
    fresh: "{percent} % aktuell",
    unfiled: "{count, plural, one {# Dokument ist} other {# Dokumente sind}} keinem Thema zugeordnet.",
  },
  search: {
    onlySource: "nur Quelle „{name}“",
    fromSource: "Quelle: {name}",
    names: {
      live: "Namen live aus der Quelle für dich gelesen; die Akademie speichert sie nicht.",
      hidden:
        "Namen entfernt: Die Quelle sagt nicht, wer es lesen darf, du gehörst nicht dazu, oder sie hat nicht geantwortet.",
    },
    showAll: "Ganzen Abschnitt zeigen",
    showLess: "Weniger zeigen",
    label: "Im Wissen suchen",
    placeholder: "Abschnitte nach Wörtern oder Bedeutung suchen …",
    search: "Suchen",
    searching: "Sucht …",
    hybrid: "Gefunden nach Wörtern und nach Bedeutung.",
    textOnly: "Nur nach Wörtern gefunden (für die Suche nach Bedeutung Embeddings unter Integrationen einrichten).",
    none: "In freigegebenen Dokumenten nichts gefunden.",
    matchedBy: {
      text: "Wörter",
      vector: "Bedeutung",
      both: "Wörter und Bedeutung",
    },
    pick: "Verwenden",
    picked: "Gewählt",
  },
  passages: {
    title: "Gespeicherte Abschnitte ({count})",
    intro:
      "Was das Portal von diesem Dokument behält, vollständig und in seiner Reihenfolge – zum Prüfen, ob jede Zeile und Seite angekommen ist. Das Lesen wird protokolliert.",
    number: "Abschnitt {n}",
    more: "Weitere laden",
    download: "Alle als Textdatei speichern",
  },
} satisfies Widen<typeof en>;

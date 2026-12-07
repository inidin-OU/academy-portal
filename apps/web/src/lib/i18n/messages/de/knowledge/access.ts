// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../../en/knowledge/access";
import type { Widen } from "../../../types";

export default {
  conflicts: {
    title: "Widersprüche",
    intro:
      "Diese Dokumente zum selben Thema sagen Unterschiedliches. Korrigieren Sie sie in ihrer Quelle und markieren Sie den Widerspruch dann als erledigt: Mitarbeitende werden mit ihrem Inhalt geschult.",
    version: "Version {version}",
    changed: "Geändert am {date}",
    resolved: "Erledigt",
    dismissed: "Kein Widerspruch",
  },
  courseSources: {
    notice:
      "Von KI aus den Dokumenten Ihrer Organisation entworfen. Prüfen Sie jede Lektion anhand ihrer Quellen und korrigieren Sie sie, bevor Sie den Kurs veröffentlichen.",
    label: "Quellen:",
    changed: "seitdem geändert",
    gone: "nicht mehr im Wissen",
  },
  freshness: {
    summary:
      "{count, plural, one {# Lektion beruht} other {# Lektionen beruhen}} auf Quellen, die sich seit ihrer Erstellung geändert haben. Lassen Sie sie neu entwerfen oder aktualisieren Sie sie selbst und bestätigen Sie, dass sie aktuell sind.",
    badge: "{count, plural, one {Quellen geändert (# Lektion)} other {Quellen geändert (# Lektionen)}}",
    changed: "Quelle seitdem geändert:",
    gone: "Quelle nicht mehr verfügbar:",
    revise: "Aus den Quellen neu entwerfen",
    revising: "Die Lektion wird aus den aktuellen Quellen neu entworfen …",
    ready: "Ein überarbeiteter Entwurf liegt vor. Prüfen Sie ihn, bevor Sie ihn übernehmen.",
    showDraft: "Entwurf anzeigen",
    hideDraft: "Entwurf ausblenden",
    apply: "Übernehmen",
    dismiss: "Verwerfen",
    failed: "Die Überarbeitung ist fehlgeschlagen: {error}",
    confirm: "Selbst aktualisiert – als aktuell bestätigen",
    confirmHint: "Übernimmt die Quellen in ihrem jetzigen Stand; der Hinweis schließt sich.",
  },
  access: {
    intro:
      "Wer ein Dokument lesen darf, kommt aus seiner Quelle: Gruppen, Personen, alle, und Labels. Hier legen Sie fest, welche Labels das Lesen einschränken, welche Teams für Gruppen stehen, die das Portal nicht selbst zuordnen kann, und was Trainer über ihre eigenen Rechte hinaus sehen dürfen. Suche, KI-Lernbegleiter und Kursentwürfe nutzen nur, was eine Person sehen darf.",
    groupsTitle: "Gruppen aus den Quellen",
    groupsIntro:
      "Gruppen aus Microsoft Entra und Google werden Personen automatisch zugeordnet. Für andere (Confluence-Gruppen, SharePoint-Websitegruppen, Windows-Gruppen ohne Entra) wählen Sie die Teams, deren Mitglieder dazugehören.",
    noGroups: "Noch keine Gruppen: Sie erscheinen, sobald Connectoren Berechtigungen melden.",
    labelsTitle: "Labels",
    labelsIntro:
      "Labels an Dokumenten, etwa Vertraulichkeitslabels. Ein Label, das das Lesen einschränkt, lässt seine Dokumente zusätzlich zu den Rechten der Quelle nur Personen der gewählten Teams lesen.",
    noLabels: "Noch keine Labels.",
    restricts: "Schränkt das Lesen ein",
    restrictsShort: "einschränkend",
    groupTeams: "Mitglieder von:",
    noTeams: "Noch keine Teams: Legen Sie sie unter Teams an (oder gleichen Sie sie mit Ihrem Verzeichnis ab).",
    clearedTeams: "Freigegeben für:",
    addTeam: "Team hinzufügen …",
    refresh: "Gruppen aller neu lesen",
    refreshed: "{count, plural, one {# Person wird} other {# Personen werden}} in den nächsten Minuten neu gelesen.",
    trainersTitle: "Trainer",
    trainersIntro:
      "Trainer sehen, was ihre eigenen Rechte erlauben. Geben Sie ihnen das gesamte Wissen oder die Gruppen und Labels der Bereiche, für die sie Schulungen erstellen.",
    noTrainers: "Keine Trainer.",
    allKnowledge: "Gesamtes Wissen",
    areas: "Bereiche:",
    addArea: "Gruppe oder Label hinzufügen …",
    checkTitle: "Was sieht eine Person?",
    resolve: "Gruppen neu lesen",
    sees: "Liest {documents} von {total} Dokumenten; als Trainer {asTrainer}.",
    resolvedAt: "Gruppen gelesen: {time}.",
    notResolved: "Gruppen noch nicht gelesen.",
    everyone: "Alle",
    via: {
      email: "Adresse",
      directory: "Verzeichnis",
      team: "Team",
      mapping: "zugeordnet",
    },
    systems: {
      entra: "Entra",
      ad: "Windows",
      google: "Google",
      sharepoint: "SharePoint",
      confluence: "Confluence",
      purview: "Purview",
      email: "E-Mail",
      domain: "Domäne",
      org: "Organisation",
      drive_label: "Drive-Label",
    },
  },
  audience: {
    title: "Wer diesen Kurs belegen darf",
    previewTitle: "Wer ihn belegen könnte",
    openToAll: "Alle in der Organisation dürfen seine Quellen lesen.",
    restricted:
      "{people} von {total} Personen dürfen alle seine Quellen lesen. Nur ihnen kann der Kurs zugewiesen werden.",
    labels: "Label {names}",
    classes: "Klassen {names}",
  },
  live: {
    title: "Live in den Quellen suchen",
    intro:
      "Durchsucht, was die Quellen gerade enthalten, über ihre Connectoren (mit deren eigenem Zugriff, deshalb nur hier), und zeigt, ob die Academy das jeweilige Dokument schon hat.",
    placeholder: "Wörter, die in den Quellen gesucht werden …",
    search: "Live suchen",
    searching: "Quellen werden durchsucht …",
    none: "In dieser Quelle nichts gefunden.",
    noSources: "Keine Ihrer Quellen kann live suchen.",
    notHeld: "Noch nicht in der Academy",
    sync: "Jetzt abgleichen",
    syncRequested: "Abgleich angestoßen",
    errors: {
      connector_offline: "Der Connector ist offline.",
      connector_timeout: "Der Connector hat nicht rechtzeitig geantwortet.",
      source_denied: "Die Quelle hat die Suche verweigert.",
      not_supported: "Dieser Connector kann nicht live suchen.",
      other: "Die Suche ist in dieser Quelle fehlgeschlagen.",
      detail: "Details: {detail}",
    },
  },
  privacy: {
    process: {
      title: "So wird ein Dokument geprüft",
      meta: "Sieben Schritte, für jedes Dokument gleich",
      read: {
        title: "Einlesen",
        text: "Die Datei wird gelesen und ihr Text liegt versiegelt im Prüfbereich. Noch durchsucht ihn nichts und kein Modell liest ihn.",
      },
      filter: {
        title: "Erste Bereinigung",
        text: "Feste Muster und die Namenserkennung auf dem Server der Plattform nehmen Namen, E-Mail-Adressen, Telefonnummern und Ähnliches heraus. Erst dann liest die Analyse den Anfang und ordnet das Dokument ein.",
      },
      review: {
        title: "Euer Prüfmodell",
        text: "Wo ihr eines eingerichtet habt, liest euer eigenes Modell das Dokument noch einmal und findet, was der Filter übersehen hat; bei einem Dokument über Personen trennt es Beschriftungen von Werten. Im Schutzmodus ist es Pflicht.",
        textManaged:
          "Euer Prüfmodell, euer eigenes oder das von der Plattform für euch gehostete, liest das Dokument noch einmal und findet, was der Filter übersehen hat; bei einem Dokument über Personen trennt es Beschriftungen von Werten. Im Schutzmodus ist es Pflicht.",
      },
      understand: {
        title: "Verstehen",
        text: "Das Modell eurer Organisation bekommt nur bereinigten Text, bei einem Dokument über Personen nur dessen Gerüst, und erklärt Inhalt und Aufbau.",
      },
      check: {
        title: "Abgleich vor dem Speichern",
        text: "Taucht ein Wert aus dem Original im Ergebnis auf (eine Zahl, ein Datum, ein Name, ein Kürzel), wird nichts als bereit gespeichert: Das Dokument wartet unter Prüfen.",
      },
      state: {
        title: "Zustand",
        text: "Bereit: Es wird genutzt. Prüfen: Eine Person gibt frei, lässt neu lesen oder lässt es aus. Ausgelassen: Es wird nicht genutzt, mit Grund.",
      },
      tidy: {
        title: "Aufräumen",
        text: "Der Rohtext im Prüfbereich wird gelöscht, sobald das Dokument fertig ist, spätestens nach sieben Tagen.",
      },
    },
    review: {
      title: "Euer Prüfmodell",
      meta: "Ein Modell auf einem eigenen Server (freiwillig, im Schutzmodus Pflicht)",
      metaManaged:
        "Ein Modell auf einem eigenen Server oder von der Plattform für euch gehostet (freiwillig, im Schutzmodus Pflicht)",
      optional:
        "Freiwillig: Ein Modell auf einem eigenen Server (vLLM, Ollama oder llama.cpp) liest jedes Dokument vorab noch einmal, findet Personen, die der Filter übersehen hat, und versteht Aufbauten, die die Plattform nicht erkennt. Ein kleines Modell mit 2–3 Milliarden Parametern auf einer CPU genügt.",
      required: "Der Schutzmodus ist an: Dokumente werden nur über euer Prüfmodell gelesen. Ohne es warten sie.",
      url: "Adresse des Servers",
      urlHint:
        "Nur https, mit Schlüssel. APIs von Cloud-Anbietern (OpenAI, Anthropic, Mistral, Azure OpenAI und ähnliche) werden abgelehnt.",
      model: "Modell",
      modelHint: "So, wie der Server es auflistet, z. B. qwen3.5:2b.",
      key: "Schlüssel",
      keySet: "Ein Schlüssel ist gesetzt: Feld leer lassen, um ihn zu behalten.",
      declaration:
        "Ich bestätige, dass dieser Server unserer Organisation gehört oder unter ihrer Kontrolle läuft und keinen Dokumenttext an Dritte gibt.",
      save: "Prüfen und speichern",
      check: "Erneut prüfen",
      remove: "Entfernen",
      seen: "Gesehen unter {address}, Zertifikat {certificate}",
      checked: "geprüft {time}",
      state: {
        ok: "Bereit",
        changed: "Geändert: erneut bestätigen",
        failed: "Nicht erreichbar",
      },
      server: {
        vllm: "vLLM",
        ollama: "Ollama",
        llamacpp: "llama.cpp",
      },
      managed: {
        badge: "Von der Plattform gehostet",
        state: {
          ok: "Bereit",
          changed: "Geändert: die Plattform prüft es",
          failed: "Nicht erreichbar: die Plattform kümmert sich darum",
        },
        intro:
          "Die Plattform hostet dieses Prüfmodell für eure Organisation als Zusatzleistung, die ihr beauftragt habt; dieser Auftrag regelt die Einzelheiten. Adresse und Schlüssel bleiben bei der Plattform; ihr seht das Modell, das sie nutzt.",
        use: "Von der Plattform gehostetes Prüfmodell verwenden",
        onHint:
          "Ein: Es liest eure Dokumente vor allem anderen. Eure eigenen Einstellungen unten sind gesperrt und bleiben erhalten.",
        offHint:
          "Aus: Euer eigenes Prüfmodell unten liest, sofern ihr eines eingerichtet habt. Ihr könnt das gehostete jederzeit wieder einschalten.",
        offRequired:
          "Der Schutzmodus ist an: Ohne Prüfmodell warten eure Dokumente. Richtet unten ein eigenes ein oder schaltet das gehostete wieder ein.",
        set: "Von der Plattform eingerichtet am {time}",
        switched: "umgeschaltet am {time} von {name}",
        locked:
          "Durch die Plattform konfiguriert: Diese Felder sind schreibgeschützt. Schaltet das gehostete Prüfmodell aus, um ein eigenes einzurichten.",
        hidden: "Durch die Plattform konfiguriert",
      },
    },
    protection: {
      title: "Schutzmodus",
      intro:
        "Für Organisationen, deren Dokumente immer sensibel sind: Kliniken, Praxen, Pflegedienste, Kanzleien, Steuerberater und andere Berufsgeheimnisträger. Im Schutzmodus werden Dokumente nur über euer Prüfmodell gelesen, und was aus Fallunterlagen abgeleitet wird, wartet auf die Freigabe durch eine Person. Der Betreiber schaltet ihn nach Prüfung eurer Erklärung frei; die Rechtsgrundlage bleibt Sache eurer Organisation.",
      state: {
        off: "Aus",
        requested: "Beantragt: Der Betreiber prüft",
        on: "An",
        declined: "Abgelehnt",
      },
      requested: "Beantragt {time}",
      responsibility: "Organisation und Verantwortung",
      responsibilityHint: "Wer beantragt, für wen, euer Datenschutzkontakt.",
      purposeBasis: "Zweck und Rechtsgrundlage",
      purposeBasisHint: "Wofür, wessen Daten, die Grundlage nach Art. 6 und die Ausnahme nach Art. 9 DSGVO, eure DSFA.",
      contractFlow: "Vertrag und Datenfluss",
      contractFlowHint:
        "Eure Auftragsverarbeiter, wo euer Prüfmodell läuft, wo Daten liegen, wann sie gelöscht werden.",
      readiness: "Betriebsbereitschaft",
      readinessHint: "Euer Prüfmodell getestet, wer Dokumente freigibt, wer was sehen darf.",
      confirm:
        "Ich bestätige, dass diese Angaben stimmen und unsere Organisation für die Rechtmäßigkeit ihrer Verarbeitung verantwortlich bleibt.",
      submit: "Schutzmodus beantragen",
    },
  },
} satisfies Widen<typeof en>;

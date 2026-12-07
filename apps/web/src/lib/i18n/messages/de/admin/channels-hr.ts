// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../../en/admin/channels-hr";
import type { Widen } from "../../../types";

export default {
  hrEvidence: {
    title: "Nachweise zurück ins HR-System",
    intro: {
      personio:
        "Abgeschlossene Schulungen gehen zurück an Personio: das Zertifikat als PDF in der Personalakte, in der Dokumentkategorie Ihrer Wahl.",
      factorial:
        "Abgeschlossene Schulungen gehen zurück an Factorial: jeder Kurs als externe Schulung mit dem Abschlusstag der Person; mit gewählter Autorin oder gewähltem Autor auch das Zertifikat in ihren Dokumenten.",
      hibob:
        "Abgeschlossene Schulungen gehen zurück an Bob: ein Eintrag je Schulung in der eigenen Tabelle Ihrer Wahl (legen Sie sie zuerst in Bob an, etwa mit Kurs, Abschlussdatum und gültig bis).",
      odoo: "Abgeschlossene Schulungen gehen zurück an Odoo: eine Zeile im Lebenslauf der Person (Typ Schulung, wo vorhanden) und das Zertifikat als Anhang.",
      frappe:
        "Abgeschlossene Schulungen gehen zurück an Frappe HRMS: ein Kommentar am Mitarbeiterdatensatz und das Zertifikat als privater Anhang.",
    },
    saved: "Gespeichert.",
    enabled: "Abgeschlossene Schulungen von Personen aus dem HR-System übertragen",
    pdf: "Zertifikat als PDF mitsenden",
    mandatoryOnly: "Nur Pflichtschulungen",
    category: "Dokumentkategorie in Personio",
    choose: "Bitte wählen …",
    none: "Nicht verwenden",
    table: "Eigene Tabelle in Bob",
    columns: {
      course: "Spalte für den Kurs",
      completedAt: "Spalte für das Abschlussdatum",
      validUntil: "Spalte für gültig bis",
      score: "Spalte für das Ergebnis (%)",
    },
    author: "Autor der Zertifikate in Factorial (E-Mail)",
    authorHint:
      "Factorial verlangt eine Person als Autor hochgeladener Dokumente. Leer lassen, um Abschlüsse ohne PDF zu senden.",
    sent: "{n} übertragen",
    pending: "{n} wartend",
    failed: "{n} fehlgeschlagen",
    since: "Schulungen, die seit {date} abgeschlossen wurden.",
    status: {
      pending: "Wartet",
      sent: "Übertragen",
      failed: "Fehlgeschlagen",
    },
    retry: "Erneut versuchen",
  },
  outlook: {
    title: "Outlook-Kalender",
    intro:
      "Gebuchte Live-Termine und Mentoring-Termine landen direkt im Outlook-Kalender der Personen; Änderungen und Absagen folgen. Dafür wird die Entra-App Ihrer Microsoft-Anmeldung genutzt. Wer nicht dazugehört, bekommt die Kalendereinladung wie bisher per E-Mail.",
    needsMicrosoft:
      "Richten Sie zuerst unter Anmeldung die Microsoft-Anmeldung (Entra ID) ein; Outlook nutzt deren App-Registrierung.",
    step1:
      "Öffnen Sie in Microsoft Entra ID die App-Registrierung → API-Berechtigungen → Microsoft Graph → Anwendungsberechtigungen → {permission}, und erteilen Sie die Administratorzustimmung.",
    step2:
      "Empfohlen: Beschränken Sie die App in Exchange Online mit einer Anwendungszugriffsrichtlinie oder RBAC für Anwendungen auf die Postfächer der Lernenden.",
    step3: "Wählen Sie hier die Anmeldung, schalten Sie die Outlook-Anbindung ein und senden Sie sich einen Test.",
    connection: "Microsoft-Anmeldung",
    enable: "Einschalten",
    saved: "Gespeichert.",
    ready: "Aktiv",
    problem: "Problem",
    lastUsed: "Zuletzt eingetragen am {date}.",
    notUsed: "Noch nichts eingetragen.",
    test: "Mit meinem Kalender testen",
    tested: "Outlook hat einen Testeintrag angenommen; er wurde wieder entfernt.",
    remove: "Ausschalten",
    removeConfirm:
      "Nicht mehr in Outlook eintragen? Vorhandene Einträge bleiben; spätere Änderungen gehen als Einladung per E-Mail.",
  },
  msteams: {
    intro:
      "Die Academy als App in Teams: Personen sehen ihre Pflichtschulungen (und die ihres Teams) in einem Tab, angemeldet über Teams, und können Hinweise im Aktivitätsfeed bekommen. Sie nutzt die eigene Entra-App Ihrer Organisation, die Ihrer Microsoft-Anmeldung.",
    needsMicrosoft:
      "Richten Sie zuerst unter Anmeldung die Microsoft-Anmeldung (Entra ID) ein; die Teams-App nutzt deren App-Registrierung.",
    connection: "Microsoft-Anmeldung",
    connectionHint: "Die App-Registrierung, mit deren Client-ID sich die Teams-App anmeldet.",
    activity: "Hinweise im Teams-Aktivitätsfeed (braucht die Graph-Berechtigung {permission})",
    saved: "Gespeichert.",
    ready: "Eingerichtet",
    version: "Paketversion 1.0.{version}",
    moved:
      "Die Akademie ist unter eine neue Adresse umgezogen. Laden Sie das Paket erneut herunter und laden Sie es im Teams Admin Center als Aktualisierung hoch (Apps verwalten → die App → Aktualisieren), damit Teams sie weiter öffnet.",
    revised:
      "Das App-Paket hat neue Texte: Der Wissensbot sagt jetzt, dass er ein KI-Assistent ist. Laden Sie das Paket erneut herunter und laden Sie es im Teams Admin Center als Aktualisierung hoch (Apps verwalten → die App → Aktualisieren).",
    step1:
      "Öffnen Sie in Microsoft Entra ID diese App-Registrierung → Eine API verfügbar machen, und setzen Sie den Anwendungs-ID-URI auf:",
    step2: "Fügen Sie den Scope access_as_user hinzu (Zustimmung durch Admins und Benutzer):",
    step3: "Fügen Sie Teams als autorisierte Clientanwendungen dieses Scopes hinzu:",
    step4:
      "Fügen Sie unter API-Berechtigungen Microsoft Graph → Anwendungsberechtigungen → {permission} hinzu und erteilen Sie die Administratorzustimmung.",
    step5:
      "Laden Sie das App-Paket herunter und laden Sie es im Teams Admin Center hoch (Teams-Apps → Apps verwalten → Neue App hochladen); geben Sie es dann für Ihre Leute frei. Nach Änderungen hier laden Sie das neue Paket hoch.",
    download: "App-Paket herunterladen",
    test: "Mir einen Testhinweis senden",
    tested: "Gesendet. Sehen Sie in Ihrem Teams-Aktivitätsfeed nach.",
    bot: "Wissens-Bot: Personen befragen die Dokumente ihrer Organisation im persönlichen Chat mit der App",
    botHint:
      "Antworten nur aus dem, was die jeweilige Person lesen darf, mit Links zu den Quellen. Braucht die Wissensquellen und den KI-Lernbegleiter; der Chat erscheint auch im Lernbegleiter im Browser.",
    botStep1:
      "Legen Sie im Azure-Portal einen Azure Bot an (Tarif F0 ist kostenlos): Typ Single Tenant, „Vorhandene App-Registrierung verwenden“ mit der Client-ID und dem Verzeichnis dieser App-Registrierung.",
    botStep2: "Setzen Sie unter Konfiguration den Messaging-Endpunkt auf:",
    botStep3: "Fügen Sie unter Kanäle Microsoft Teams hinzu. Laden Sie danach das neue Paket herunter und hoch.",
    remove: "Teams-App entfernen",
    removeConfirm: "Teams-App entfernen? Tabs melden sich nicht mehr an, und Hinweise gehen wieder per E-Mail.",
  },
  delivery: {
    title: "Benachrichtigungen",
    default: "Wie Personen von Schulungen erfahren",
    hint: "Jede Person kann unter Mein Konto anders wählen. Ohne eingerichteten Kanal geht es per E-Mail.",
    saved: "Gespeichert.",
  },
  slack: {
    intro:
      "Installieren Sie die Slack-App der Plattform in Ihrem Workspace: Personen sehen dann ihre Schulungen im Home-Tab der App und können Erinnerungen als Direktnachricht wählen. Personen werden über ihre E-Mail-Adresse gefunden.",
    install: "In Slack installieren",
    installed: "Installiert",
    installedNow: "Slack ist installiert.",
    cancelled: "Die Installation wurde in Slack abgebrochen.",
    failed:
      "Slack konnte nicht installiert werden. Versuchen Sie es erneut oder prüfen Sie, ob dieser Workspace schon von einer anderen Organisation genutzt wird.",
    defaultHint: "Jede Person kann unter Mein Konto selbst wählen.",
    saved: "Gespeichert.",
    test: "Mir eine Testnachricht senden",
    tested: "Gesendet. Sehen Sie in Slack nach.",
    remove: "Aus Slack entfernen",
    removeConfirm: "Slack-App entfernen? Ihr Zugriff wird sofort widerrufen; Erinnerungen kommen wieder per E-Mail.",
  },
  hr: {
    identityPending:
      "{count} Aktualisierungen des Anmeldeverzeichnisses stehen aus. Sie werden automatisch erneut versucht.",
    identityHint:
      "Namen und E-Mail können optional vom HR-System geführt werden. E-Mail-Änderungen erfordern eine geprüfte Organisationsdomain und melden die Person ab.",
    statusHint: "Ein eigener Status muss ACTIVE oder INACTIVE enthalten.",
    mappingTitle: "Quellfelder",
    mappingHint:
      "Ohne Zuordnung werden die Standardfelder verwendet. Nach dem Verbinden können Sie die verfügbaren IDs laden. Leere Attributwerte löschen ein Feld; nicht verfügbare Attribute stoppen den Lauf.",
    loadFields: "Quellattribute laden",
    endDate: "Letzter Beschäftigungstag",
    managerMappingHint: "Das Attribut muss die Personen-ID des Vorgesetzten in {system} enthalten.",
    managerMappingHintGeneric:
      "Der Wert muss den Vorgesetzten auf dieselbe Weise benennen wie die Personen selbst: entweder über die E-Mail-Adresse oder die Personalnummer, je nachdem, was unter „Personen abgleichen nach“ ausgewählt wurde.",
    attributeKind: "Attributreferenz",
    notMapped: "Keine Quelle gewählt",
    standardField: "Standardfeld",
    attributeId: "Attribut-ID",
    globalId: "Globale ID",
    timeZone: "Zeitzone der Organisation",
    timeZoneHint:
      "Tägliche Läufe und Beschäftigungsdaten verwenden diese Ortszeit; leer gelassen die Zeitzone Ihrer Organisation. Verpasste Läufe werden später am selben Tag nachgeholt.",
    title: "HR-System",
    intro:
      "Übernehmen Sie Ihre Personen aus dem HR-System: Neue Mitarbeitende werden angelegt, Stelle, Abteilung, Standort, Eintrittsdatum und Vorgesetzte folgen ihm, und Ausgeschiedene werden gesperrt (nie gelöscht). Jeder Lauf steht mit seinen Änderungen in der Liste.",
    connect: "HR-System verbinden",
    steps: {
      access: "System und Zugriff",
      fields: "Felder und Zuordnung",
      schedule: "Zuordnung von Personen und Zeitplan",
    },
    runsMore: "Mehr anzeigen ({count} mehr)",
    system: "HR-System",
    hookDocsFor: "Webhook-Anleitung von {system}",
    baseUrl: "Adresse Ihrer Instanz",
    baseUrlHint:
      "https und aus dem Internet erreichbar. Instanzen nur im internen Netz binden Sie über den lokalen Connector an.",
    database: "Odoo-Datenbank",
    mappingHintFields: "Optional: ein Feld Ihres HR-Systems über seinen technischen Feldnamen übernehmen.",
    fieldName: "Feldname",
    authorizeHint:
      "OrangeHRM gibt den Zugriff erst frei, wenn eine Administratorin oder ein Administrator einmal zustimmt. Tragen Sie diese Weiterleitungsadresse beim OAuth-Client in OrangeHRM ein (Admin → Configuration → Register OAuth Client) und erlauben Sie dann den Zugriff.",
    authorize: "Zugriff in OrangeHRM erlauben",
    authorized: "Zugriff auf OrangeHRM erlaubt. Erstellen Sie jetzt eine Vorschau.",
    authorizationFailed:
      "OrangeHRM hat den Zugriff nicht erlaubt. Prüfen Sie Client und Weiterleitungsadresse und versuchen Sie es erneut.",
    webhookHintFrappe:
      "Legen Sie in Frappe einen Webhook für das Dokument Employee an (nach Einfügen, nach Speichern) mit dieser Adresse, aktivieren Sie die Sicherheit und tragen Sie das Geheimnis hier ein. Änderungen starten dann einen Lauf.",
    howTo: {
      personio:
        "Legen Sie in Personio unter Einstellungen → Integrationen → API-Zugangsdaten Zugangsdaten mit Lesezugriff auf Personen, Beschäftigungen, Organisationseinheiten und Arbeitsorte an und tragen Sie sie hier ein.",
      frappe:
        "Öffnen Sie in Frappe HRMS den Benutzer, der Mitarbeitende liest (Leserechte auf Employee und Department), erzeugen Sie unter Einstellungen → API-Zugang die Schlüssel und tragen Sie API-Schlüssel und Geheimnis hier ein.",
      orangehrm:
        "Registrieren Sie in OrangeHRM 5 unter Admin → Configuration → Register OAuth Client einen OAuth-Client mit der Weiterleitungsadresse, die nach dem Speichern erscheint, und tragen Sie Client-ID und Geheimnis hier ein.",
      odoo: "Erstellen Sie in Odoo einen API-Schlüssel für einen Benutzer mit Lesezugriff auf Mitarbeitende (Einstellungen → Kontosicherheit → Neuer API-Schlüssel). Tragen Sie Login, Schlüssel und Datenbank ein. Unterstützt werden Odoo 18 und 19.",
      horilla:
        "Verwenden Sie in Horilla ein Konto, das alle Mitarbeitenden sehen darf. Tragen Sie Benutzername und Passwort ein; die Plattform meldet sich über die Horilla-API an.",
      file: "Eine Exportdatei, etwa ein Workday-Bericht oder ein DATEV-, SAP- oder Excel-Export, als CSV dort abgelegt, wo die Plattform sie nach Zeitplan abruft: über HTTPS oder auf einem SFTP-Server. Die erste Zeile benennt die Spalten; die Kennung ist die E-Mail-Adresse oder die Personalnummer, je nach „Personen zuordnen über“. Datumsangaben als 2025-03-31 oder 31.03.2025.",
      datev:
        "Ein Stammdatenexport aus DATEV Lohn und Gehalt oder LODAS (Daten-Analyse-System, etwa die Auswertung „Stammdatenexport“), als CSV mit Kopfzeile dort abgelegt, wo die Plattform ihn nach Zeitplan abruft: über HTTPS oder auf einem SFTP-Server. Läuft DATEV nur in Ihrem Netz oder bei Ihrer Steuerberatung, nutzen Sie den lokalen Connector mit den DATEV-Spaltennamen. Deutsche Feldnamen wie Personalnummer, Vorname, Familienname, E-Mail, Tätigkeit, Abteilung, Betriebsstätte, Eintrittsdatum und Austrittsdatum werden erkannt; andere Spalten wählen Sie unten. Ordnen Sie Personen über die Personalnummer zu, wenn der Export nicht für alle eine E-Mail-Adresse enthält.",
      rest: "Jedes HR-System mit einer API, die Personen als JSON auflistet. Beschreiben Sie sie: Adresse der Liste, Anmeldung, wie Seiten aufeinander folgen und wo Kennung und Felder im Eintrag einer Person stehen. Die Vorschau zeigt dann, was ein Lauf ändern würde.",
      connector:
        "Für HR-Quellen, die aus dem Internet nicht erreichbar sind: ein lokales DATEV, Active Directory oder LDAP, eine HR-Datenbank. Ein Connector läuft in Ihrem Netz, liest die Quelle mit eigenen Zugangsdaten, die ihn nie verlassen, und antwortet der Plattform über eine ausgehende Verbindung. Wissensquellen müssen dafür nicht eingeschaltet sein.",
      factorial:
        "Legen Sie in Factorial unter Einstellungen → API-Schlüssel einen Schlüssel an (Zugriff auf das ganze Unternehmen) und tragen Sie ihn hier ein.",
      hibob:
        "Legen Sie in Bob einen Service-User an (Einstellungen → Integrationen → Service users) mit Lesezugriff auf die Grund-, Arbeits- und Lebenszyklusfelder der Mitarbeitenden, und tragen Sie ID und Token hier ein.",
      workday:
        "Legen Sie in Workday einen Integration System User (ISU) mit eigener Sicherheitsgruppe und Get-Zugriff auf Mitarbeiterdaten, Organisationen und Standorte an. Erstellen Sie einen erweiterten benutzerdefinierten Bericht über alle Mitarbeitenden, auch ausgeschiedene, mit diesen Spalten-Aliasen: Employee_ID, Email, First_Name, Last_Name, Business_Title, Department, Location, Hire_Date, Termination_Date, Active und Manager_ID (die Employee_ID der Führungskraft). Aktivieren Sie ihn als Webservice, teilen Sie ihn mit dem ISU und tragen Sie hier die Adresse des Berichts (Aktionen → Webservice → URLs anzeigen, JSON) sowie Name und Passwort des ISU ein.",
      successfactors:
        "Legen Sie in SuccessFactors einen technischen Benutzer mit Leserechten (Role-Based Permissions) auf Benutzer und ihre Jobinformationen an. Erzeugen Sie ein Schlüsselpaar, registrieren Sie das X.509-Zertifikat unter Admin Center → Manage OAuth2 Client Applications und tragen Sie hier den API-Server Ihres Rechenzentrums, die Company ID, die ID des technischen Benutzers, den API-Schlüssel des Clients und den privaten Schlüssel ein. Die Plattform signiert ihre SAML-Assertion selbst; die Basic-Anmeldung, die SAP abschaltet, wird nicht verwendet.",
    },
    credentials: {
      personio: {
        id: "Client-ID",
        secret: "Client-Geheimnis",
      },
      frappe: {
        id: "API-Schlüssel",
        secret: "API-Geheimnis",
      },
      orangehrm: {
        id: "Client-ID",
        secret: "Client-Geheimnis",
      },
      odoo: {
        id: "Login",
        secret: "API-Schlüssel",
      },
      horilla: {
        id: "Benutzername",
        secret: "Passwort",
      },
      sftp: {
        id: "Benutzername",
        secret: "Passwort",
      },
      basic: {
        id: "Benutzername",
        secret: "Passwort",
      },
      bearer: {
        id: "Token",
        secret: "Token",
      },
      rest_header: {
        id: "API-Schlüssel",
        secret: "API-Schlüssel",
      },
      oauth2: {
        id: "Client-ID",
        secret: "Client-Geheimnis",
      },
      factorial: {
        id: "API-Schlüssel",
        secret: "API-Schlüssel",
      },
      hibob: {
        id: "Service-User-ID",
        secret: "Token",
      },
      workday: {
        id: "Integration System User",
        secret: "Passwort",
      },
      successfactors: {
        id: "Technischer Benutzer (User-ID)",
        secret: "API-Schlüssel des OAuth-Clients",
      },
    },
    fileKind: "CSV-Datei (HTTPS oder SFTP)",
    datevKind: "DATEV Lohn und Gehalt / LODAS (Exportdatei)",
    workday: {
      reportUrl: "Adresse des Berichts (Webservice)",
      reportUrlHint:
        "Die JSON-Adresse des benutzerdefinierten Berichts in Workday, …/ccx/service/customreport2/…; https und aus dem Internet erreichbar.",
    },
    successfactors: {
      apiServer: "API-Server",
      apiServerHint:
        "Die API-Adresse Ihres Rechenzentrums, etwa https://api55.sapsf.eu (siehe SAPs Liste der API-Server).",
      companyId: "Company ID",
      privateKey: "Privater Schlüssel (PEM)",
      privateKeyHint: "Der unverschlüsselte RSA-Schlüssel, dessen Zertifikat beim OAuth-Client registriert ist.",
      privateKeyKeep: "Leer lassen, um den gespeicherten Schlüssel zu behalten.",
    },
    mappingHintColumns:
      "Spalten werden über ihre Standardnamen gelesen (siehe Beispieldatei); wählen Sie hier eine andere Spalte für ein Feld.",
    columnName: "Spalte",
    file: {
      transport: "Abruf über",
      encoding: "Zeichenkodierung",
      delimiter: "Trennzeichen",
      auto: "Erkennen",
      tab: "Tabulator",
      url: "Adresse der Datei",
      auth: "Anmeldung",
      authNone: "Keine",
      authBasic: "Benutzername und Passwort",
      authBearer: "Token",
      host: "SFTP-Server",
      port: "Port",
      path: "Pfad der Datei",
      trusted: "Vertrauter Host-Schlüssel: {fingerprint}",
      sample: "Beispieldatei herunterladen",
      hostUnknown:
        "Der SFTP-Server zeigt diesen Host-Schlüssel. Vergleichen Sie ihn mit dem Schlüssel, den Ihnen die Administration des Servers nennt, und vertrauen Sie ihm dann.",
      hostChanged:
        "Der Host-Schlüssel des SFTP-Servers hat sich geändert. Das kann bedeuten, dass der Server ersetzt wurde oder dass jemand dazwischen sitzt. Vertrauen Sie dem neuen Schlüssel erst, wenn die Administration ihn bestätigt.",
      trustKey: "Diesem Schlüssel vertrauen und speichern",
      privateKey: "Privater Schlüssel (statt Passwort)",
      privateKeyHint: "OpenSSH oder PEM. Mit Passphrase tragen Sie diese als Passwort ein.",
    },
    restKind: "Andere HR-API (REST, JSON)",
    mappingHintPaths:
      "Wo jedes Feld im Eintrag einer Person steht, als Pfad wie work.email; „Felder laden“ listet die Pfade der ersten Person.",
    jsonPath: "JSON-Pfad",
    rest: {
      url: "Adresse der Personenliste",
      urlHint: "Mit festen Abfrageparametern. Muss https sein und aus dem Internet erreichbar.",
      auth: "Anmeldung",
      auths: {
        none: "Keine",
        header: "API-Schlüssel in einem Header",
        bearer: "Bearer-Token",
        basic: "Benutzername und Passwort",
        oauth2: "OAuth 2.0 Client Credentials",
      },
      headerName: "Name des Headers",
      tokenUrl: "Token-Adresse",
      scope: "Scope (optional)",
      itemsPath: "Pfad der Liste in der Antwort",
      itemsPathHint: "Leer, wenn die Antwort selbst die Liste ist.",
      idPath: "Pfad der Kennung der Person",
      pagination: "Seiten",
      modes: {
        none: "Alles in einer Antwort",
        page: "Seitennummer",
        offset: "Versatz",
        cursor: "Cursor",
        next_url: "Adresse der nächsten Seite",
      },
      param: "Parameter",
      cursorPath: "Pfad des nächsten Cursors",
      nextPath: "Pfad der Adresse der nächsten Seite",
      size: "Seitengröße",
      sizeHint: "Name des Parameters (optional) und Anzahl je Seite.",
      sizeParam: "Parameter",
      start: "Erste Seite",
    },
    connectorKind: "Lokaler Connector (hinter Ihrer Firewall)",
    connector: {
      type: "Connector",
      typeHint:
        "academy.people-ldap für Active Directory oder LDAP, academy.people-csv für eine Exportdatei auf einem lokalen Server, oder die Kennung Ihres eigenen Connectors.",
      create: "Connector anlegen",
      defaultName: "HR-Connector",
      made: "Connector {type}",
      online: "Verbunden",
      offline: "Nicht verbunden",
      tokenOnce:
        "Kopieren Sie diese Werte jetzt; das Token wird nur einmal angezeigt. Setzen Sie sie dort, wo der Connector läuft.",
      start:
        "Starten Sie dann den Connector (siehe „Lokale HR-Connectors“ in der Dokumentation) und klicken Sie „Speichern und prüfen“.",
    },
    webhookHintFactorial:
      "Abonnieren Sie in Factorial einen Webhook für Anlage, Änderung und Austritt von Mitarbeitenden mit dieser Adresse und einer selbst gewählten Challenge (mindestens 16 Zeichen), und tragen Sie dieselbe Challenge hier ein. Änderungen starten dann einen Lauf.",
    webhookHintHibob:
      "Legen Sie in Bob einen Webhook (v2) für die Mitarbeiterereignisse (created, updated, joined, left) mit dieser Adresse an und tragen Sie sein Geheimnis hier ein. Bob signiert jeden Aufruf; Änderungen starten dann einen Lauf.",
    clientId: "Client-ID",
    clientSecret: "Client-Geheimnis",
    keepSecret: "Leer lassen, um {hint} zu behalten.",
    ownedFields: "Felder, die das HR-System führt",
    ownedFieldsHint: "Diese lassen sich hier nicht mehr von Hand, per CSV, SCIM oder Entra ändern.",
    fields: {
      firstName: "Vorname",
      lastName: "Nachname",
      email: "E-Mail",
      status: "Beschäftigungsstatus",
      jobTitle: "Stelle",
      department: "Abteilung",
      location: "Standort",
      employeeNumber: "Personalnummer",
      entryDate: "Eintrittsdatum",
      managerId: "Vorgesetzte Person",
    },
    matchBy: "Personen finden über",
    matchEmail: "E-Mail-Adresse",
    matchNumber: "Personalnummer",
    teamsFrom: "Teams aus",
    noTeams: "Keine Teams",
    syncHour: "Täglicher Lauf um",
    createPeople: "Neue Mitarbeitende anlegen (nur Adressen Ihrer nachgewiesenen Domains)",
    deactivate: "Ausgeschiedene sperren, ebenso Personen, die in zwei Läufen im HR-System fehlen",
    enabled: "Täglich abgleichen",
    saveAndCheck: "Speichern und prüfen",
    saved: "Gespeichert und geprüft.",
    running: "Läuft täglich",
    notConfirmed: "Noch nicht bestätigt",
    off: "Aus",
    lastSuccess: "letzter Lauf {when}",
    confirmHint:
      "Prüfen Sie zuerst die Vorschau. Der erste Lauf bestätigt die Verbindung; danach läuft der Abgleich täglich.",
    preview: "Vorschau",
    runNow: "Jetzt abgleichen",
    confirmAndRun: "Bestätigen und abgleichen",
    confirmRun:
      "Die Änderungen der Vorschau jetzt übernehmen? Personen werden wie aufgeführt angelegt, geändert und gesperrt.",
    settings: "Einstellungen",
    webhook: "Webhook-Adresse",
    webhookHint:
      "Legen Sie in Personio einen Webhook mit dieser Adresse für Personen- und Beschäftigungsänderungen an. Erstellen Sie dort das Signaturgeheimnis und tragen Sie es mit der Unternehmens-ID hier ein. Änderungen warten, bis die HR-Verbindung aktiviert und bestätigt ist.",
    suppressed: "{count} gelöschte Personen wurden von diesem Lauf ausgeschlossen.",
    hookCompany: "Personio-Unternehmens-ID",
    hookSecret: "Signaturgeheimnis",
    hookRotationHint:
      "Das Geheimnis wird nicht erneut angezeigt. Aktualisieren Sie beim Wechsel beide Systeme gemeinsam; das vorherige Geheimnis bleibt sieben Tage gültig.",
    hookConfigured: "Signierte Zustellung eingerichtet",
    hookNotConfigured: "Signatur noch nicht eingerichtet",
    hookPending: "Änderungen warten auf Abgleich",
    hookReceived: "zuletzt empfangen {when}",
    hookRemove: "Webhook deaktivieren",
    hookSetupRequired:
      "Richten Sie die signierte Personio-Zustellung ein, um Änderungen wieder sofort zu erhalten. Der tägliche Abgleich läuft weiter.",
    disconnect: "Trennen",
    disconnectConfirm: "Das HR-System trennen? Personen und ihre Daten bleiben; es wird nichts mehr abgeglichen.",
    failed: "Der Lauf ist fehlgeschlagen.",
    nothingToDo: "Keine Änderungen.",
    counts: "{people} Personen · {create} neu · {update} geändert · {deactivate} gesperrt · {error} Fehler",
    modes: {
      preview: "Vorschau",
      apply: "Lauf",
    },
    triggers: {
      schedule: "täglich",
      manual: "von Hand",
      webhook: "Webhook",
    },
    actions: {
      create: "Neu",
      update: "Geändert",
      deactivate: "Gesperrt",
      reactivate: "Entsperrt",
      unchanged: "Unverändert",
      skip: "Übersprungen",
      error: "Fehler",
    },
    messages: {
      hr_identity_scope: "Die Person benötigt ein internes Konto in dieser Organisation.",
      user_exists: "Diese E-Mail wird bereits von einem anderen Konto der Organisation verwendet.",
      left: "(ausgeschieden)",
      not_here: "(nicht hier; Anlegen ist aus)",
      no_email: "(keine E-Mail-Adresse)",
      employee_number_missing: "(Personalnummer fehlt)",
      employee_number_ambiguous: "(Personalnummer passt zu mehreren Personen)",
      domain_not_proven: "(Domain nicht nachgewiesen)",
      manager_not_found: "(Vorgesetzte Person nicht gefunden)",
      missing: "(fehlt im HR-System)",
      too_few_people: "(das HR-System lieferte viel zu wenige Personen; niemand wurde gesperrt)",
      invalid_manager: "(Vorgesetzte Person ungültig)",
      manager_cycle: "(Berichtslinie wäre zirkulär)",
    },
  },
} satisfies Widen<typeof en>;

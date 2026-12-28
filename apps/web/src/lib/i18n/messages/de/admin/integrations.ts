// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../../en/admin/integrations";
import type { Widen } from "../../../types";

export default {
  platforms: {
    title: "Lernplattform verbinden",
    subtitle:
      "Ermöglichen Sie es, Ihre Kurse aus Moodle, Canvas, Blackboard oder Brightspace zu öffnen – die Ergebnisse werden automatisch zurückgemeldet.",
    duplicate: "Ihre Organisation hat diese Lernplattform bereits verbunden (dieselbe Plattform-ID und Client-ID).",
    howTo:
      "Geben Sie diese Angaben an die Person weiter, die Ihre Lernplattform betreut (sie fügt Academy als „LTI-1.3-Tool“ hinzu):",
    loginUrl: "Anmeldeadresse",
    ownLoginUrl: "Anmeldeadresse für diese Plattform:",
    launchUrl: "Startadresse",
    deepLinkUrl: "Adresse der Kursauswahl",
    jwksUrl: "Adresse des öffentlichen Schlüssels",
    copied: "Kopiert",
    connected: "Verbundene Plattformen",
    none: "Noch keine Plattformen verbunden.",
    remove: "Entfernen",
    removeConfirm: "{name} entfernen? Kurse können dann nicht mehr von dort geöffnet werden.",
    addTitle: "Plattform hinzufügen",
    addHint: "Die Administration Ihrer Plattform erhält diese Werte beim Hinzufügen von Academy.",
    name: "Name",
    namePlaceholder: "Unser Moodle",
    issuer: "Plattform-ID (Issuer)",
    clientId: "Client-ID",
    deploymentIds: "Deployment-IDs",
    deploymentIdsHint: "Mehrere durch Kommas trennen.",
    authUrl: "Autorisierungsadresse",
    tokenUrl: "Token-Adresse",
    keysUrl: "Adresse des öffentlichen Schlüssels (JWKS)",
    add: "Plattform hinzufügen",
  },
  advanced: {
    intro: "Einstellungen, die die meisten Organisationen nie ändern müssen.",
    keys: {
      title: "Verschlüsselung",
      subtitle:
        "Unterhaltungen mit dem KI-Assistenten und Mentoring-Notizen werden mit dem eigenen Schlüssel Ihrer Organisation verschlüsselt gespeichert.",
      empty:
        "Noch kein Schlüssel. Er wird automatisch erstellt, sobald die ersten vertraulichen Daten gespeichert werden.",
      version: "Schlüssel {version}",
      states: {
        active: "In Gebrauch",
        retired: "Alt (noch lesbar)",
        destroyed: "Vernichtet",
      },
      platformKey: "Von Academy verwaltet",
      ownKey: "Ihr Schlüsseldienst ({host})",
      rotate: "Neuen Schlüssel erstellen",
      rotated: "Schlüssel {version} ist jetzt in Gebrauch.",
      reencrypt: "Ältere Daten neu verschlüsseln",
      reencrypted:
        "{count, plural, one {# Eintrag wurde} other {# Einträge wurden}} mit dem aktuellen Schlüssel neu verschlüsselt.",
      byokTitle: "Eigenen Schlüsseldienst verwenden",
      byokHint:
        "Für Organisationen, die ihre Schlüssel selbst verwahren müssen. Ihr Dienst ver- und entschlüsselt die Schlüssel; Academy sieht Ihren Hauptschlüssel nie. Wenn Sie den Zugriff entziehen, werden die Daten unlesbar.",
      byokUrl: "Adresse des Schlüsseldienstes",
      byokToken: "Zugriffstoken",
      byokSave: "Meinen Schlüsseldienst verwenden",
      byokSaved: "Schlüssel {version} wird jetzt von Ihrem Schlüsseldienst verwahrt.",
      destroyTitle: "Alle Schlüssel vernichten",
      destroyHint:
        "Nur beim Verlassen von Academy: Alle verschlüsselten Inhalte werden dauerhaft unlesbar, auch in Sicherungskopien.",
      destroy: "Alle Schlüssel vernichten …",
      destroyMeta: "Nur beim Verlassen von Academy. Dieser Vorgang kann nicht rückgängig gemacht werden.",
      destroyPrompt: "Das kann nicht rückgängig gemacht werden. Geben Sie zur Bestätigung „{phrase}“ ein.",
      destroyed: "{count, plural, one {# Schlüssel wurde} other {# Schlüssel wurden}} vernichtet.",
    },
    model: {
      title: "Lernmodell",
      subtitle:
        "Academy schätzt ein, wie gut jede lernende Person jedes Thema beherrscht. Bei genügend Antworten wird die Schätzung an Ihre Lernenden angepasst. Für Themen mit zu wenigen Daten gelten sinnvolle Standardwerte.",
      refit: "Jetzt aktualisieren",
      refitting: "Wird aktualisiert …",
      result: "{fitted} von {total} Themen anhand der Antworten Ihrer Lernenden aktualisiert.",
      empty: "Noch nicht genügend Antworten: Alle Themen verwenden die Standardwerte.",
      colTopic: "Thema",
      colPrior: "Schon gewusst",
      colLearn: "Lernzuwachs pro Versuch",
      colSlip: "Flüchtigkeitsfehler",
      colGuess: "Glückstreffer",
      colData: "Grundlage",
      data: "{learners} Lernende, {answers} Antworten",
    },
  },
  payments: {
    title: "Online-Zahlung (Stripe)",
    intro:
      "Verbinden Sie das Stripe-Konto Ihrer Organisation, damit kostenpflichtige Kurse gekauft werden können. Käufer bezahlen auf der sicheren Seite von Stripe; der Kurs wird freigeschaltet, sobald Stripe die Zahlung bestätigt.",
    statusOwn: "Verbunden mit {account}",
    statusOwnUnnamed: "Mit Ihrem Stripe-Konto verbunden",
    statusMarketplace:
      "Zahlungen laufen über den Marktplatz der Plattform: Das Geld geht im Stripe-Konto der Plattform ein, die Rechnung kommt von der Plattform.",
    statusMarketplaceNotReady:
      "Sie verkaufen über den Marktplatz, aber die Plattform hat noch kein Stripe-Konto verbunden. Kostenpflichtige Kurse können noch nicht gekauft werden.",
    statusNoWay:
      "Die Plattform erlaubt Ihrer Organisation derzeit keinen Verkauf. Kostenpflichtige Kurse können nicht gekauft werden.",
    statusNone: "Nicht verbunden. Kostenpflichtige Kurse können noch nicht gekauft werden.",
    live: "Live-Modus",
    test: "Testmodus",
    keyHint: "Schlüssel {hint}",
    step1: "Öffnen Sie im Stripe-Dashboard Entwickler → API-Schlüssel und kopieren Sie den geheimen Schlüssel.",
    step2:
      "Öffnen Sie Entwickler → Webhooks → Endpunkt hinzufügen, fügen Sie diese Adresse ein und wählen Sie diese Ereignisse:",
    step3: "Speichern Sie den Endpunkt und kopieren Sie dann sein Signaturgeheimnis.",
    webhookUrl: "Webhook-Adresse",
    events: "Ereignisse",
    secretKey: "Geheimer Schlüssel",
    secretKeyPlaceholder: "sk_live_…",
    secretKeyKeep: "Leer lassen, um die gespeicherten Schlüssel zu behalten.",
    webhookSecret: "Webhook-Signaturgeheimnis",
    webhookSecretPlaceholder: "whsec_…",
    smallBusiness: "Wir berechnen keine Umsatzsteuer",
    smallBusinessHint:
      "Zum Beispiel nach der Kleinunternehmerregelung Ihres Landes. Stripe Tax bleibt aus. Was auf der Rechnung stehen muss, schreiben Sie unten als Hinweis; welche Regel gilt, hängt von Ihrem Land ab.",
    vatNote: "Warum Sie keine Umsatzsteuer berechnen",
    vatNoteHint:
      "Käufer sehen es unter jedem Preis, nach „Gesamtpreis. Der Verkäufer berechnet keine Umsatzsteuer.“: die Regel, nach der Sie keine Umsatzsteuer berechnen, so wie Ihr Land sie nennt. Höchstens 300 Zeichen.",
    vatNotePlaceholder: "z. B. die Kleinunternehmerregelung in Ihrem Land",
    invoiceNote: "Hinweis auf jeder Rechnung",
    invoiceNoteHint:
      "Ihr eigener Text am Fuß jeder Rechnung, z. B. warum keine Umsatzsteuer berechnet wird. Höchstens 500 Zeichen.",
    invoiceNotePlaceholder: "z. B. der Hinweis, den Ihr Land für Kleinunternehmen vorschreibt",
    automaticTax: "Mehrwertsteuer mit Stripe Tax berechnen",
    automaticTaxHint:
      "Aktivieren Sie zuerst Stripe Tax in Ihrem Stripe-Dashboard. Die Preise enthalten dann die Steuer.",
    invoices:
      "Stripe stellt zu jedem Kauf eine Rechnung in Ihrem Namen aus, mit Adresse und USt-ID der Käuferin oder des Käufers. Lernende finden sie unter „Käufe & Rechnungen“.",
    connect: "Stripe verbinden",
    change: "Schlüssel und Steuereinstellungen ändern",
    save: "Speichern",
    saving: "Wird bei Stripe geprüft …",
    saved: "Gespeichert. Stripe hat den Schlüssel akzeptiert.",
    savedOptions: "Gespeichert.",
    disconnect: "Trennen",
    disconnectConfirm:
      "Stripe trennen? Kostenpflichtige Kurse können erst wieder gekauft werden, wenn Sie es erneut verbinden.",
    disconnected: "Stripe wurde getrennt.",
    testCard: "Zum Ausprobieren verwenden Sie Testschlüssel (sk_test_…) und die Karte 4242 4242 4242 4242.",
    routeTitle: "Wie Ihre Organisation verkauft",
    route: {
      own: "Mit Ihrem eigenen Stripe-Konto",
      marketplace: "Über den Marktplatz der Plattform",
    },
    routeHint: {
      own: "Das Geld geht direkt bei Ihnen ein, Stripe stellt die Rechnungen in Ihrem Namen aus. Zahlung auf Rechnung und Kurspakete gibt es nur so.",
      marketplace:
        "Kein eigenes Stripe-Konto nötig: Die Plattform nimmt die Zahlungen ein und stellt die Rechnungen aus.",
    },
    routeSaved: "Gespeichert.",
    ownNotAllowed:
      "Auf dieser Plattform verkaufen Organisationen über den Marktplatz der Plattform; ein eigenes Stripe-Konto ist nicht vorgesehen.",
  },
  integrations: {
    speechTitle: "Spracherkennung",
    speechAbout:
      "Wandelt Sprache in Text um: Live-Untertitel in Live-Terminen und Transkripte von Videos. Nutzen Sie die Whisper-API von OpenAI oder Ihren eigenen, OpenAI-kompatiblen Whisper-Server, dann verlässt Gesprochenes Ihre Infrastruktur nicht.",
    speechWhere: "OpenAI: platform.openai.com → API keys.",
    speechOwn: "Eigener Server (OpenAI-kompatibel)",
    speechEndpoint: "Serveradresse",
    speechEndpointHint:
      "Die Basisadresse, z. B. https://whisper.example.com; der Server muss unter /v1/audio/transcriptions antworten.",
    speechKeyOptional: "API-Schlüssel (falls Ihr Server einen verlangt)",
    speechOwnKeyHint: "Leer lassen, wenn Ihr Server ohne Schlüssel antwortet.",
    speechModel: "Modell",
    speechModelHint:
      "whisper-1 bei OpenAI; auf dem eigenen Server der Name des Modells, das er ausführt (z. B. large-v3).",
    speechModelIs: "Modell {model}",
    embeddingsTitle: "Embeddings",
    embeddingsAbout:
      "Wandelt Abschnitte Ihrer Wissensquellen in Vektoren um, für die Suche nach Bedeutung, Beinahe-Duplikate und Widersprüche. Nutzen Sie OpenAI, Mistral oder einen eigenen OpenAI-kompatiblen Server (Ollama, Text Embeddings Inference), damit Dokumente Ihre Infrastruktur nicht verlassen. Ein Modellwechsel bettet alles neu ein.",
    embeddingsWhere:
      "OpenAI: platform.openai.com → API keys. Mistral: https://api.mistral.ai mit dem Modell mistral-embed.",
    embeddingsOpenai: "OpenAI",
    embeddingsEndpoint: "Serveradresse",
    embeddingsEndpointHint:
      "Seine Basisadresse, z. B. https://api.mistral.ai oder https://embeddings.example.com; er muss unter /v1/embeddings antworten.",
    embeddingsKeyOptional: "API-Schlüssel (falls der Server einen braucht)",
    embeddingsOwnKeyHint: "Leer lassen, wenn Ihr Server Anfragen ohne Schlüssel annimmt.",
    embeddingsModel: "Modell",
    embeddingsModelHint:
      "text-embedding-3-small bei OpenAI, mistral-embed bei Mistral; auf einem eigenen Server der Name seines Modells (z. B. bge-m3).",
    embeddingsModelIs: "Modell {model}",
    llmTitle: "Sprachmodell",
    llmAbout:
      "Darauf laufen die KI-Funktionen Ihrer Organisation: Übungsfragen, Antwortentwürfe nach Live-Terminen, Videoskripte sowie die Analyse von Wissensquellen mit Kursentwürfen. Verbinden Sie das Konto Ihrer Organisation bei Anthropic, OpenAI, Mistral AI oder Google Gemini oder Ihren eigenen OpenAI-kompatiblen Server (z. B. Azure OpenAI, vLLM, Ollama). Texte gehen nur an den Anbieter, den Sie wählen; die Nutzung wird über Ihr Konto dort abgerechnet. Die Ausnahme ist der KI-Lernbegleiter („KI fragen“): Er dient Lernenden über alle Organisationen hinweg und läuft auf der KI der Plattform.",
    llmMissing:
      "Noch nicht verbunden: Übungsfragen und alle KI-Werkzeuge sind für Ihre Organisation ausgeschaltet. Der KI-Lernbegleiter läuft auf der KI der Plattform und braucht es nicht.",
    llmVendor: "Anbieter",
    llmCompatible: "Eigener Server (OpenAI-kompatibel)",
    llmWhere: {
      anthropic: "Anthropic: console.anthropic.com → API Keys.",
      openai: "OpenAI: platform.openai.com → API keys.",
      mistral: "Mistral AI: console.mistral.ai → API Keys.",
      gemini: "Google Gemini: aistudio.google.com → Get API key.",
    },
    llmEndpoint: "Serveradresse",
    llmEndpointHint:
      "Seine Basisadresse, z. B. https://llm.example.com oder für Azure OpenAI https://<ressource>.openai.azure.com/openai/v1; Anfragen gehen an …/v1/chat/completions.",
    llmKeyOptional: "API-Schlüssel (falls Ihr Server einen braucht)",
    llmOwnKeyHint: "Leer lassen, wenn Ihr Server Anfragen ohne Schlüssel annimmt.",
    llmModel: "Modell",
    llmModelHint: "Der genaue Name des Modells, wie ihn der Anbieter nennt.",
    llmOwnModelHint:
      "Der Name des Modells, das Ihr Server betreibt (z. B. llama-3.3-70b-instruct; bei Azure OpenAI der Name der Bereitstellung).",
    llmModelIs: "Modell {model}",
    llmKeyGuide: "Wie Sie den Schlüssel erstellen, steht in der Anleitung oben.",
    models: {
      check: "Prüfen",
      reload: "Modelle laden",
      loading: "Modelle werden geladen …",
      first: "„Prüfen“ prüft den Schlüssel beim Anbieter und lädt die Modelle, die Sie damit nutzen können.",
      storedHint:
        "„Modelle laden“ fragt mit dem gespeicherten Schlüssel nach den Modellen, z. B. um ein neueres zu wählen.",
      count: "{count, plural, one {# passendes Modell} other {# passende Modelle}}, das neueste zuerst.",
      option: "{model} ({date})",
      other: "Anderes Modell eingeben …",
      otherLabel: "Name des Modells",
      unlisted: "Dieser Server nennt keine Modelle: Geben Sie den Namen ein.",
      none: "Der Anbieter nennt für diesen Schlüssel keine passenden Modelle: Geben Sie den Namen ein.",
    },
    llmGuide: {
      title: "So richten Sie {vendor} ein",
      intro:
        "Richten Sie Konto und Vertrag beim Anbieter im Namen Ihrer Organisation ein und fügen Sie den Schlüssel selbst hier ein; geben Sie ihn nicht weiter. Bezeichnungen in den Konsolen der Anbieter können sich ändern.",
      ownServer: "Azure OpenAI oder einen eigenen Server",
      pick: "Klicken Sie danach auf „Prüfen“ und wählen Sie unter „Modell“ eines aus der Liste.",
      steps: {
        account: "Konto",
        project: "Projekt oder Workspace",
        key: "Schlüssel",
        region: "Datenstandort",
        limit: "Ausgabelimit",
        dpa: "Auftragsverarbeitung",
      },
      anthropic: {
        account:
          "Unter console.anthropic.com ein Konto für Ihre Organisation anlegen und unter Billing eine Zahlungsmethode oder Guthaben hinterlegen.",
        project:
          "Unter Settings → Workspaces einen eigenen Workspace für die Academy anlegen, damit Verbrauch und Limits getrennt bleiben.",
        key: "Im Workspace unter API Keys einen Schlüssel erstellen, kopieren und unten einfügen; er wird nur einmal angezeigt.",
        region:
          "Die Anthropic-API verarbeitet Anfragen nicht garantiert in der EU. Brauchen Sie EU-Verarbeitung, wählen Sie Mistral AI oder Azure OpenAI in einer EU-Region.",
        limit: "Unter Settings → Limits für den Workspace ein monatliches Ausgabelimit setzen.",
        dpa: "Die Datenverarbeitungsvereinbarung mit Standardvertragsklauseln ist Teil der kommerziellen Bedingungen von Anthropic (anthropic.com/legal); legen Sie sie für Ihre Unterlagen ab.",
      },
      openai: {
        account:
          "Unter platform.openai.com eine Organisation anlegen und unter Settings → Billing eine Zahlungsmethode oder Guthaben hinterlegen.",
        project: "Unter Settings → Projects ein eigenes Projekt für die Academy anlegen.",
        key: "Im Projekt unter API keys einen Schlüssel erstellen, kopieren und unten einfügen; er wird nur einmal angezeigt.",
        region:
          "Standardmäßig verarbeitet OpenAI Anfragen auch außerhalb der EU. Datenresidenz in Europa wählen Sie beim Anlegen eines Projekts; OpenAI muss sie freischalten. Ein solches Projekt verbinden Sie hier als „Eigener Server (OpenAI-kompatibel)“ mit der Adresse https://eu.api.openai.com.",
        limit: "Unter Settings → Limits ein Budget und eine Benachrichtigung für Organisation und Projekt setzen.",
        dpa: "Das Data Processing Addendum unter openai.com/policies/data-processing-addendum über das dort verlinkte Formular abschließen.",
      },
      mistral: {
        account:
          "Unter console.mistral.ai ein Konto und eine Organisation anlegen und unter Billing eine Zahlungsmethode hinterlegen.",
        project: "Einen eigenen Workspace für die Academy anlegen, damit Verbrauch und Schlüssel getrennt bleiben.",
        key: "Im Workspace unter API Keys einen Schlüssel erstellen, kopieren und unten einfügen.",
        region:
          "Mistral AI hat seinen Sitz in Frankreich und gibt an, API-Daten in der EU zu hosten; den genauen Standort nennt die Dokumentation des Anbieters.",
        limit: "Unter Billing bzw. Limits ein monatliches Ausgabelimit setzen.",
        dpa: "Die Datenverarbeitungsvereinbarung ist Teil der Bedingungen (mistral.ai/terms). Prüfen Sie in den Einstellungen, dass Ihre Daten nicht zum Training genutzt werden, und lassen Sie sich das im Zweifel von Mistral bestätigen.",
      },
      gemini: {
        account:
          "Unter aistudio.google.com mit einem Google-Konto Ihrer Organisation anmelden; abgerechnet wird über ein Google-Cloud-Projekt.",
        project:
          "Unter Get API key ein eigenes Google-Cloud-Projekt für die Academy anlegen oder wählen und dafür die Abrechnung aktivieren: In der EU dürfen nur kostenpflichtige Dienste genutzt werden.",
        key: "Im selben Projekt einen API-Schlüssel erstellen, kopieren und unten einfügen.",
        region:
          "Die Gemini API bietet keine Regionswahl; Anfragen können außerhalb der EU verarbeitet werden. EU-Regionen gibt es bei Google nur über Vertex AI, das hier nicht angebunden ist.",
        limit:
          "In der Google Cloud Console unter Billing → Budgets & alerts ein Budget mit Benachrichtigung setzen. Ein Budget warnt nur, es stoppt die Nutzung nicht.",
        dpa: "Für die kostenpflichtige Nutzung gelten die Gemini-API-Bedingungen (ai.google.dev/gemini-api/terms) zusammen mit Googles Datenverarbeitungsvereinbarung; legen Sie beide für Ihre Unterlagen ab.",
      },
      compatible: {
        account:
          "Azure OpenAI: im Azure-Portal eine Azure-OpenAI-Ressource bzw. ein Azure-AI-Foundry-Projekt anlegen. Eigener Server: einen Server mit OpenAI-kompatibler Schnittstelle betreiben, z. B. vLLM oder Ollama.",
        project: "Bei Azure ein Modell bereitstellen (Deployment); dessen Name erscheint unten als Modell.",
        key: "Azure: unter Keys and Endpoint den Schlüssel kopieren und als Serveradresse https://<ressource>.openai.azure.com/openai/v1 eintragen. Eigener Server: seine Adresse und, falls nötig, seinen Schlüssel.",
        region:
          "Azure: die Ressource in einer EU-Region anlegen und als Bereitstellungstyp „Data Zone EU“ oder „Standard“ in dieser Region wählen. Eigener Server: Die Daten bleiben dort, wo Sie ihn betreiben.",
        limit:
          "Azure: unter Cost Management ein Budget mit Warnung setzen und das Kontingent (Tokens pro Minute) der Bereitstellung begrenzen.",
        dpa: "Azure: Mit Ihrem Vertrag gilt die Datenschutzvereinbarung für Microsoft-Produkte und -Dienste (DPA). Eigener Server: Betreiben Sie ihn selbst, ist kein weiterer Anbieter beteiligt.",
      },
    },
    title: "Integrationen",
    intro:
      "Verbinden Sie die Konten Ihrer Organisation (die KI-Anbieter finden Sie auf der Registerkarte „Anbieter & Aufgaben“): DeepL (Übersetzung), „HeyGen“ und „Synthesia“ (KI-Videos) sowie „LiveAvatar“ (Live-Tutor). Die Schlüssel werden beim Anbieter validiert und verschlüsselt gespeichert; die Nutzung wird über Ihre dortigen Konten abgerechnet. KI-generierte Videos sind für Lernende stets als solche gekennzeichnet.",
    liveavatarAbout:
      "Live-Tutor in Kursen und Moderator von Präsentationen: ein sprechender Avatar, der per Sprache aus dem Kursinhalt antwortet oder die Folien vorträgt.",
    liveavatarWhere:
      "In LiveAvatar (app.liveavatar.com): Einstellungen → API-Schlüssel. Sitzungen verbrauchen Ihr LiveAvatar-Guthaben.",
    deeplAbout:
      "Texte auf Abruf, Lektionen, ganze Kurse, Video-Untertitel und Dokumente (PDF, Word, PowerPoint) in über 30 Sprachen übersetzen.",
    deeplWhere:
      "In DeepL: Konto → API-Schlüssel. Auch kostenlose Schlüssel (enden auf :fx) funktionieren, mit monatlichem Zeichenlimit.",
    bflAbout:
      "Kursbilder von einer KI: sehr realistische Fotos von Lernenden, Seminarräumen, Arbeitsplätzen und mehr. Läuft auf den EU-Servern von Black Forest Labs (Deutschland).",
    bflWhere:
      "Im BFL-Dashboard (dashboard.bfl.ai): API-Schlüssel → Schlüssel erstellen. Jedes Bild verbraucht Guthaben Ihres Kontos.",
    openaiAbout: "Kursbilder von einer KI mit OpenAI GPT Image: setzt ausführliche Beschreibungen sehr genau um.",
    openaiWhere:
      "Auf der OpenAI-Plattform (platform.openai.com): API keys → geheimen Schlüssel erstellen. Für Bilder kann eine verifizierte Organisation nötig sein.",
    gemini_imageAbout:
      "Kursbilder, von KI gemacht mit Googles Gemini-Bildmodellen („Nano Banana“): stark bei detailreichen Szenen und lesbarem Text im Bild.",
    gemini_imageWhere:
      "In Google AI Studio (aistudio.google.com/apikey): Schlüssel in einem Google-Cloud-Projekt mit aktivierter Abrechnung erstellen und auf die Gemini API beschränken.",
    fireflyAbout:
      "Kursbilder, von KI gemacht mit Adobe Firefly, trainiert mit Inhalten, die Adobe nutzen darf; jedes Bild trägt Adobes Content Credentials.",
    fireflyWhere:
      "In der Adobe Developer Console: Ihr Projekt mit der Firefly API → OAuth Server-to-Server → Client Secret. Die Client-ID tragen Sie oben ein.",
    pictures: {
      model: "Modell",
      modelHint: "Lässt sich später ändern, ohne den Schlüssel erneut einzugeben.",
      clientId: "Client-ID",
      secret: "Client Secret",
      price: "Preis pro Bild (€)",
      priceHint: "Was ein Bild Ihre Organisation nach Ihrem Adobe-Vertrag kostet.",
      guideTitle: "So richten Sie {name} ein",
      guideIntro:
        "Richten Sie Konto und Vertrag beim Anbieter im Namen Ihrer Organisation ein und fügen Sie den Schlüssel selbst hier ein; geben Sie ihn nicht weiter. Bezeichnungen in den Konsolen der Anbieter können sich ändern.",
      steps: {
        account: "Konto",
        key: "Schlüssel",
        region: "Speicherort der Daten",
        cost: "Kosten",
        dpa: "Auftragsverarbeitungsvertrag",
      },
      bfl: {
        account:
          "Legen Sie unter dashboard.bfl.ai ein Konto für Ihre Organisation an und kaufen Sie Guthaben (1 Credit = 0,01 $).",
        key: "Erstellen Sie unter API keys einen Schlüssel, kopieren Sie ihn und fügen Sie ihn unten ein.",
        region:
          "Die Academy nutzt den EU-Endpunkt von Black Forest Labs (api.eu.bfl.ai); Anfragen werden in der EU verarbeitet.",
        cost: "Abgerechnet pro Megapixel; ein 16:9-Bild der Academy zählt als 2 Megapixel: FLUX.2 [pro] etwa 0,05 €, [max] und [flex] etwa 0,10 €, [klein] etwa 0,02 €. Die Bilder tragen Content Credentials von Black Forest Labs.",
        dpa: "Die Bedingungen zur Auftragsverarbeitung sind Teil der Bedingungen der BFL API (bfl.ai/legal); legen Sie sie zu Ihren Unterlagen.",
      },
      openai: {
        account:
          "Legen Sie unter platform.openai.com eine Organisation an und laden Sie unter Settings → Billing Guthaben auf; für GPT Image kann eine verifizierte Organisation nötig sein.",
        key: "Erstellen Sie in einem eigenen Projekt für die Academy unter API keys einen Schlüssel, kopieren Sie ihn und fügen Sie ihn unten ein.",
        region: "OpenAI verarbeitet Anfragen standardmäßig auch außerhalb der EU.",
        cost: "Pro Bild in der gewählten Qualität: niedrig etwa 0,02 €, mittel etwa 0,07 €, hoch etwa 0,25 €. Ist OpenAI verbunden, prüft seine kostenlose Moderation auch die Bilder der anderen Generatoren.",
        dpa: "Schließen Sie das Data Processing Addendum unter openai.com/policies/data-processing-addendum über das dort verlinkte Formular ab.",
      },
      gemini_image: {
        account:
          "Melden Sie sich unter aistudio.google.com mit einem Google-Konto Ihrer Organisation an und aktivieren Sie die Abrechnung für ein Google-Cloud-Projekt: Die Bildmodelle haben keine kostenlose Stufe, und in der EU dürfen nur kostenpflichtige Dienste genutzt werden.",
        key: "Erstellen Sie unter Get API key einen Schlüssel in diesem Projekt, beschränken Sie ihn auf die Gemini API, kopieren Sie ihn und fügen Sie ihn unten ein.",
        region:
          "Die Gemini API bietet keine Wahl der Region; Anfragen können außerhalb der EU verarbeitet werden. Jedes Bild trägt Googles unsichtbares SynthID-Wasserzeichen.",
        cost: "Pro 16:9-Bild nach Googles Preisliste: Nano Banana Pro etwa 0,14 €, Nano Banana 3 etwa 0,06 €, Nano Banana 2 etwa 0,11 €, Nano Banana 2 Lite etwa 0,04 €.",
        dpa: "Für die kostenpflichtige Nutzung gelten die Gemini-API-Bedingungen mit Googles Auftragsverarbeitungsbedingungen; Google nutzt Prompts und Bilder bezahlter Nutzung nicht zur Verbesserung seiner Produkte.",
      },
      firefly: {
        account:
          "Adobe lizenziert Firefly Services per Vertrag. Wird die Firefly API in der Adobe Developer Console nicht angeboten, fragen Sie Ihren Ansprechpartner bei Adobe.",
        key: "Legen Sie in der Adobe Developer Console (developer.adobe.com/console) ein Projekt an, fügen Sie die Firefly API mit „OAuth Server-to-Server“ hinzu und kopieren Sie Client-ID und Client Secret („Retrieve client secret“) in die Felder unten.",
        region:
          "Adobe verarbeitet Anfragen in seiner eigenen Cloud; wo, regelt Ihr Vertrag mit Adobe. Jedes Bild trägt Adobes Content Credentials, die die Academy beibehält.",
        cost: "Adobe veröffentlicht keinen Preis pro Bild: Tragen Sie ein, was ein Bild Ihre Organisation nach ihrem Vertrag kostet.",
        dpa: "Die Bedingungen zur Auftragsverarbeitung sind Teil Ihres Vertrags mit Adobe; legen Sie sie zu Ihren Unterlagen.",
      },
      order: {
        title: "Reihenfolge der Bildgeneratoren",
        intro:
          "Welcher verbundene Generator ein Bild zuerst macht. Fotos und Titelbilder folgen der einen Liste, Illustrationen und Diagramme der anderen; ein Generator, der in einer Liste fehlt, wird für diese Art nicht genutzt. Ohne eigene Reihenfolge gilt die der Plattform.",
        photo: "Fotos und Titelbilder",
        drawing: "Illustrationen und Diagramme",
        own: "Es gilt die eigene Reihenfolge Ihrer Organisation.",
        platform: "Es gilt die Reihenfolge der Plattform.",
        notConnected: "nicht verbunden",
        up: "Nach oben",
        down: "Nach unten",
        remove: "Entfernen",
        add: "{provider} hinzufügen",
        save: "Reihenfolge speichern",
        follow: "Reihenfolge der Plattform nutzen",
        saved: "Reihenfolge gespeichert.",
      },
    },
    pexelsAbout:
      "Kostenlose Fotos für Kurs-Titelbilder von Pexels. Das gewählte Foto wird heruntergeladen; der Fotograf wird unter dem Titelbild genannt.",
    pexelsWhere: "Kostenlos unter pexels.com/api: API-Schlüssel anfordern.",
    pixabayAbout:
      "Kostenlose Fotos für Kurs-Titelbilder von Pixabay. Das gewählte Foto wird heruntergeladen; der Fotograf wird unter dem Titelbild genannt.",
    pixabayWhere: "Kostenlos unter pixabay.com/api/docs: Nach der Anmeldung steht dort Ihr Schlüssel.",
    heygenAbout:
      "Avatar-Videos aus Skript oder Vorlage, der Video Agent (ein Video aus einem Prompt und Ihren Dokumenten) und Übersetzung in viele Sprachen.",
    heygenWhere: "In HeyGen: Einstellungen → API → API-Schlüssel kopieren.",
    heygenNote:
      "Kostenlose HeyGen-Konten sind nur für private Zwecke erlaubt. Verwenden Sie für Schulungen einen bezahlten Plan.",
    synthesiaAbout:
      "Avatar-Videos aus Skripten und Vorlagen, kostenlose Testvideos mit Wasserzeichen und Vertonung in viele Sprachen.",
    synthesiaWhere:
      "In Synthesia: Konto → Integrationen → API-Schlüssel. Die API braucht einen bezahlten Plan, der sie enthält.",
    notConnected: "Nicht verbunden",
    connectedAs: "Verbunden mit {account}",
    connected: "Verbunden",
    keyHint: "Schlüssel {hint}",
    webhookOn: "Benachrichtigungen aktiv",
    webhookOff: "Keine Benachrichtigungen: Fertige Videos werden alle paar Minuten abgefragt.",
    apiKey: "API-Schlüssel",
    apiKeyReplace: "Geben Sie einen neuen Schlüssel ein, um den gespeicherten zu ersetzen.",
    apiKeyKeep: "Leer lassen, um den gespeicherten Schlüssel zu behalten; ein neuer ersetzt ihn.",
    connect: "Verbinden",
    replace: "Schlüssel ersetzen",
    apply: "Übernehmen",
    checking: "Wird bei {provider} geprüft …",
    saved: "Verbunden. {provider} hat den Schlüssel akzeptiert.",
    disconnect: "Trennen",
    disconnectConfirm:
      "{provider} trennen? Bis Sie es wieder verbinden, können damit keine neuen Videos erstellt werden. Videos in der Mediathek bleiben erhalten.",
    disconnected: "{provider} wurde getrennt.",
  },
} satisfies Widen<typeof en>;

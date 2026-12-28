// Admin: platforms, advanced settings, payments and the integrations.

export default {
  platforms: {
    title: "Connect a learning platform",
    subtitle:
      "Let people open your courses from Moodle, Canvas, Blackboard or Brightspace, with their results sent back automatically.",
    duplicate: "Your organisation has registered this learning platform already (the same platform ID and client ID).",
    howTo: "Give these details to whoever manages your learning platform (they'll add Academy as an “LTI 1.3 tool”):",
    loginUrl: "Login address",
    ownLoginUrl: "Login address for this platform:",
    launchUrl: "Launch address",
    deepLinkUrl: "Course picker address",
    jwksUrl: "Public key address",
    copied: "Copied",
    connected: "Connected platforms",
    none: "No platforms connected yet.",
    remove: "Remove",
    removeConfirm: "Remove {name}? People can no longer open courses from it.",
    addTitle: "Add a platform",
    addHint: "Your platform administrator gets these values when adding Academy.",
    name: "Name",
    namePlaceholder: "Our Moodle",
    issuer: "Platform ID (issuer)",
    clientId: "Client ID",
    deploymentIds: "Deployment IDs",
    deploymentIdsHint: "Separate several with commas.",
    authUrl: "Authorisation address",
    tokenUrl: "Token address",
    keysUrl: "Public key address (JWKS)",
    add: "Add platform",
  },
  advanced: {
    intro: "Settings most organisations never need to change.",
    keys: {
      title: "Encryption",
      subtitle:
        "Conversations with the AI assistant and mentoring notes are stored encrypted with your organisation's own key.",
      empty: "No key yet. One is created automatically when the first private data is saved.",
      version: "Key {version}",
      states: { active: "In use", retired: "Old (still readable)", destroyed: "Destroyed" },
      platformKey: "Managed by Academy",
      ownKey: "Your key service ({host})",
      rotate: "Create a new key",
      rotated: "Key {version} is now in use.",
      reencrypt: "Re-encrypt older data",
      reencrypted: "{count, plural, one {# item was} other {# items were}} re-encrypted with the current key.",
      byokTitle: "Use your own key service",
      byokHint:
        "For organisations that must hold their own keys. Your service wraps and unwraps keys; Academy never sees your master key. If you revoke access, the data becomes unreadable.",
      byokUrl: "Key service address",
      byokToken: "Access token",
      byokSave: "Use my key service",
      byokSaved: "Key {version} is now held by your key service.",
      destroyTitle: "Destroy all keys",
      destroyHint:
        "Only when leaving Academy: every encrypted item becomes permanently unreadable, including in backups.",
      destroy: "Destroy all keys…",
      destroyMeta: "Only when leaving Academy. Can't be undone.",
      destroyPrompt: "This can't be undone. Type “{phrase}” to confirm.",
      destroyed: "{count, plural, one {# key was} other {# keys were}} destroyed.",
    },
    model: {
      title: "Learning model",
      subtitle:
        "Academy estimates how well each learner knows each topic. With enough answers, it adjusts the estimate to your learners. Topics with too little data use sensible defaults.",
      refit: "Update now",
      refitting: "Updating…",
      result: "{fitted} of {total} topics updated from your learners' answers.",
      empty: "Not enough answers yet: all topics use the defaults.",
      colTopic: "Topic",
      colPrior: "Knew it already",
      colLearn: "Learns per try",
      colSlip: "Careless mistakes",
      colGuess: "Lucky guesses",
      colData: "Based on",
      data: "{learners} learners, {answers} answers",
    },
  },
  payments: {
    title: "Online payment (Stripe)",
    intro:
      "Connect your organisation's Stripe account so people can buy paid courses. Buyers pay on Stripe's secure page; the course opens as soon as Stripe confirms the payment.",
    statusOwn: "Connected to {account}",
    statusOwnUnnamed: "Connected to your Stripe account",
    statusMarketplace:
      "Payments go through the platform's marketplace: the money comes into the platform's Stripe account, and the invoice comes from the platform.",
    statusMarketplaceNotReady:
      "You sell through the marketplace, but the platform hasn't connected a Stripe account yet. Paid courses can't be bought yet.",
    statusNoWay: "The platform doesn't let your organisation sell at the moment. Paid courses can't be bought.",
    statusNone: "Not connected. Paid courses can't be bought yet.",
    live: "Live mode",
    test: "Test mode",
    keyHint: "Key {hint}",
    step1: "In the Stripe dashboard, open Developers → API keys and copy the secret key.",
    step2: "Open Developers → Webhooks → Add endpoint, paste this address and select these events:",
    step3: "Save the endpoint, then copy its signing secret.",
    webhookUrl: "Webhook address",
    events: "Events",
    secretKey: "Secret key",
    secretKeyPlaceholder: "sk_live_…",
    secretKeyKeep: "Leave empty to keep the saved keys.",
    webhookSecret: "Webhook signing secret",
    webhookSecretPlaceholder: "whsec_…",
    smallBusiness: "We charge no VAT",
    smallBusinessHint:
      "For example under your country's small-business scheme. Stripe Tax stays off. Write what the invoice must say in the note below; which rule applies depends on your country.",
    vatNote: "Why you charge no VAT",
    vatNoteHint:
      "Shown to buyers under every price, after “Total price. The seller charges no VAT.”: the rule that exempts you, as your country names it. At most 300 characters.",
    vatNotePlaceholder: "e.g. the small-business rule of your country",
    invoiceNote: "Note on every invoice",
    invoiceNoteHint: "Your own text at the foot of every invoice, e.g. why no VAT is charged. At most 500 characters.",
    invoiceNotePlaceholder: "e.g. the note your country requires for small businesses",
    automaticTax: "Add VAT with Stripe Tax",
    automaticTaxHint: "Activate Stripe Tax in your Stripe dashboard first. Prices then include tax.",
    invoices:
      "Stripe issues an invoice in your name for every purchase, with the buyer's address and VAT ID. Learners find it under Purchases & invoices.",
    connect: "Connect Stripe",
    change: "Change keys and tax settings",
    save: "Save",
    saving: "Checking with Stripe…",
    saved: "Saved. Stripe accepted the key.",
    savedOptions: "Saved.",
    disconnect: "Disconnect",
    disconnectConfirm: "Disconnect Stripe? Paid courses can't be bought until you connect it again.",
    disconnected: "Stripe was disconnected.",
    testCard: "To try it out, use test keys (sk_test_…) and the card 4242 4242 4242 4242.",
    routeTitle: "How your organisation sells",
    route: { own: "With your own Stripe account", marketplace: "Through the platform's marketplace" },
    routeHint: {
      own: "The money comes straight to you, and Stripe issues the invoices in your name. Payment on invoice and course bundles only work this way.",
      marketplace: "No Stripe account of your own needed: the platform takes the payments and issues the invoices.",
    },
    routeSaved: "Saved.",
    ownNotAllowed:
      "On this platform organisations sell through the platform's marketplace; a Stripe account of their own isn't provided for.",
  },
  integrations: {
    speechTitle: "Speech recognition",
    speechAbout:
      "Turns speech into text: live captions in live sessions and transcripts of videos. Use OpenAI's Whisper API, or your own OpenAI-compatible Whisper server, so speech never leaves your infrastructure.",
    speechWhere: "OpenAI: platform.openai.com → API keys.",
    speechOwn: "Own server (OpenAI-compatible)",
    speechEndpoint: "Server address",
    speechEndpointHint:
      "Its base address, e.g. https://whisper.example.com; it must answer at /v1/audio/transcriptions.",
    speechKeyOptional: "API key (if your server needs one)",
    speechOwnKeyHint: "Leave empty if your server takes requests without a key.",
    speechModel: "Model",
    speechModelHint: "whisper-1 at OpenAI; on your own server the name of the model it runs (e.g. large-v3).",
    speechModelIs: "Model {model}",
    embeddingsTitle: "Embeddings",
    embeddingsAbout:
      "Turns passages of your knowledge sources into vectors for search by meaning, near-duplicates and contradictions. Use OpenAI, Mistral or your own OpenAI-compatible server (Ollama, Text Embeddings Inference), so documents never leave your infrastructure. Changing the model embeds everything again.",
    embeddingsWhere:
      "OpenAI: platform.openai.com → API keys. Mistral: https://api.mistral.ai with the model mistral-embed.",
    embeddingsOpenai: "OpenAI",
    embeddingsEndpoint: "Server address",
    embeddingsEndpointHint:
      "Its base address, e.g. https://api.mistral.ai or https://embeddings.example.com; it must answer at /v1/embeddings.",
    embeddingsKeyOptional: "API key (if the server needs one)",
    embeddingsOwnKeyHint: "Leave empty if your server takes requests without a key.",
    embeddingsModel: "Model",
    embeddingsModelHint:
      "text-embedding-3-small at OpenAI, mistral-embed at Mistral; on your own server the name of its model (e.g. bge-m3).",
    embeddingsModelIs: "Model {model}",
    llmTitle: "Language model",
    llmAbout:
      "Your organisation's AI features run on it: practice questions, answer drafts after live sessions, video scripts, and the analysis of knowledge sources with course drafts. Connect your organisation's account with Anthropic, OpenAI, Mistral AI or Google Gemini, or your own OpenAI-compatible server (e.g. Azure OpenAI, vLLM, Ollama). Texts go only to the provider you choose; usage is billed to your account there. The AI learning companion (“Ask AI”) is the exception: it serves learners across organisations and runs on the platform's AI.",
    llmMissing:
      "Not connected yet: practice questions and all AI tools are off for your organisation. The AI learning companion runs on the platform's AI and doesn't need it.",
    llmVendor: "Provider",
    llmCompatible: "Own server (OpenAI-compatible)",
    llmWhere: {
      anthropic: "Anthropic: console.anthropic.com → API keys.",
      openai: "OpenAI: platform.openai.com → API keys.",
      mistral: "Mistral AI: console.mistral.ai → API keys.",
      gemini: "Google Gemini: aistudio.google.com → Get API key.",
    },
    llmEndpoint: "Server address",
    llmEndpointHint:
      "Its base address, e.g. https://llm.example.com, or for Azure OpenAI https://<resource>.openai.azure.com/openai/v1; requests go to …/v1/chat/completions.",
    llmKeyOptional: "API key (if your server needs one)",
    llmOwnKeyHint: "Leave empty if your server takes requests without a key.",
    llmModel: "Model",
    llmModelHint: "The model's exact name, as the provider gives it.",
    llmOwnModelHint:
      "The name of the model your server runs (e.g. llama-3.3-70b-instruct; for Azure OpenAI, the deployment name).",
    llmModelIs: "Model {model}",
    llmKeyGuide: "How to create the key is described in the guide above.",
    models: {
      check: "Check",
      reload: "Load models",
      loading: "Loading models …",
      first: "“Check” verifies the key with the provider and loads the models you can use with it.",
      storedHint: "“Load models” asks for the models with the stored key, e.g. to choose a newer one.",
      count: "{count, plural, one {# suitable model} other {# suitable models}}, newest first.",
      option: "{model} ({date})",
      other: "Enter another model…",
      otherLabel: "Model name",
      unlisted: "This server doesn't list its models: enter the name.",
      none: "The provider lists no suitable models for this key: enter the name.",
    },
    llmGuide: {
      title: "How to set up {vendor}",
      intro:
        "Set up the account and contract with the provider on behalf of your organisation and paste the key here yourself; don't pass it on. Labels in the providers' consoles may change.",
      ownServer: "Azure OpenAI or your own server",
      pick: "Then click “Check” and choose one from the list under “Model”.",
      steps: {
        account: "Account",
        project: "Project or workspace",
        key: "Key",
        region: "Data location",
        limit: "Spending limit",
        dpa: "Data processing agreement",
      },
      anthropic: {
        account:
          "Create an account for your organisation at console.anthropic.com and add a payment method or credit under Billing.",
        project:
          "Create a workspace of its own for the Academy under Settings → Workspaces, so usage and limits stay separate.",
        key: "In the workspace, create a key under API Keys, copy it and paste it below; it is shown only once.",
        region:
          "The Anthropic API does not guarantee that requests are processed in the EU. If you need processing in the EU, choose Mistral AI or Azure OpenAI in an EU region.",
        limit: "Set a monthly spending limit for the workspace under Settings → Limits.",
        dpa: "The data processing agreement with standard contractual clauses is part of Anthropic's commercial terms (anthropic.com/legal); file it with your records.",
      },
      openai: {
        account:
          "Create an organisation at platform.openai.com and add a payment method or credit under Settings → Billing.",
        project: "Create a project of its own for the Academy under Settings → Projects.",
        key: "In the project, create a key under API keys, copy it and paste it below; it is shown only once.",
        region:
          "By default, OpenAI also processes requests outside the EU. You choose data residency in Europe when you create a project; OpenAI has to enable it. Connect such a project here as “Own server (OpenAI-compatible)” with the address https://eu.api.openai.com.",
        limit: "Set a budget and an alert for the organisation and the project under Settings → Limits.",
        dpa: "Conclude the Data Processing Addendum at openai.com/policies/data-processing-addendum using the form linked there.",
      },
      mistral: {
        account: "Create an account and an organisation at console.mistral.ai and add a payment method under Billing.",
        project: "Create a workspace of its own for the Academy, so usage and keys stay separate.",
        key: "In the workspace, create a key under API Keys, copy it and paste it below.",
        region:
          "Mistral AI is based in France and states that it hosts API data in the EU; the provider's documentation gives the exact location.",
        limit: "Set a monthly spending limit under Billing or Limits.",
        dpa: "The data processing agreement is part of the terms (mistral.ai/terms). Check in the settings that your data is not used for training, and if in doubt, have Mistral confirm it.",
      },
      gemini: {
        account:
          "Sign in at aistudio.google.com with a Google account of your organisation; billing runs through a Google Cloud project.",
        project:
          "Under Get API key, create or choose a Google Cloud project of its own for the Academy and enable billing for it: in the EU, only paid services may be used.",
        key: "Create an API key in the same project, copy it and paste it below.",
        region:
          "The Gemini API offers no choice of region; requests may be processed outside the EU. Google offers EU regions only through Vertex AI, which is not connected here.",
        limit:
          "Set a budget with an alert in the Google Cloud Console under Billing → Budgets & alerts. A budget only warns; it doesn't stop usage.",
        dpa: "Paid use is governed by the Gemini API terms (ai.google.dev/gemini-api/terms) together with Google's data processing agreement; file both with your records.",
      },
      compatible: {
        account:
          "Azure OpenAI: create an Azure OpenAI resource or an Azure AI Foundry project in the Azure portal. Own server: run a server with an OpenAI-compatible interface, e.g. vLLM or Ollama.",
        project: "On Azure, deploy a model (deployment); its name appears below as the model.",
        key: "Azure: copy the key under Keys and Endpoint and enter https://<resource>.openai.azure.com/openai/v1 as the server address. Own server: its address and, if needed, its key.",
        region:
          "Azure: create the resource in an EU region and choose “Data Zone EU” or “Standard” in that region as the deployment type. Own server: the data stays where you run it.",
        limit:
          "Azure: set a budget with an alert under Cost Management and limit the deployment's quota (tokens per minute).",
        dpa: "Azure: with your contract, the Microsoft Products and Services Data Protection Addendum (DPA) applies. Own server: if you run it yourself, no other provider is involved.",
      },
    },
    title: "Integrations",
    intro:
      "Connect your organisation's own accounts (the AI providers have their own tab, “Providers & tasks”): DeepL (translation), HeyGen and Synthesia (AI videos) and LiveAvatar (live tutor). Keys are checked with the provider and stored encrypted; usage is billed to your accounts there. AI-generated videos are always marked as such for learners.",
    liveavatarAbout:
      "Live tutor in courses and presenter of presentations: a talking avatar that answers by voice from the course material or presents the slides.",
    liveavatarWhere: "In LiveAvatar (app.liveavatar.com): Settings → API key. Sessions use your LiveAvatar credits.",
    deeplAbout:
      "Translate texts on demand, lessons, whole courses, video subtitles and documents (PDF, Word, PowerPoint) into 30+ languages.",
    deeplWhere: "In DeepL: Account → API keys. Free keys (ending in :fx) work too, with a monthly character limit.",
    bflAbout:
      "Course pictures made by AI: very realistic photos of learners, classrooms, workplaces and more. Runs on the EU servers of Black Forest Labs (Germany).",
    bflWhere:
      "In the BFL dashboard (dashboard.bfl.ai): API keys → create a key. Each picture uses credits of your account.",
    openaiAbout: "Course pictures made by AI with OpenAI GPT Image: follows detailed descriptions closely.",
    openaiWhere:
      "In the OpenAI platform (platform.openai.com): API keys → create a secret key. Image generation may need a verified organisation.",
    gemini_imageAbout:
      "Course pictures made by AI with Google's Gemini image models (“Nano Banana”): strong at detailed scenes and legible text in pictures.",
    gemini_imageWhere:
      "In Google AI Studio (aistudio.google.com/apikey): create a key in a Google Cloud project with billing enabled and restrict it to the Gemini API.",
    fireflyAbout:
      "Course pictures made by AI with Adobe Firefly, trained on content Adobe is licensed to use; each picture carries Adobe's Content Credentials.",
    fireflyWhere:
      "In the Adobe Developer Console: your Firefly API project → OAuth Server-to-Server → client secret. Enter the client ID above.",
    pictures: {
      model: "Model",
      modelHint: "Can be changed later without entering the key again.",
      clientId: "Client ID",
      secret: "Client secret",
      price: "Price per picture (€)",
      priceHint: "What one picture costs your organisation under its Adobe contract.",
      guideTitle: "How to set up {name}",
      guideIntro:
        "Set up the account and contract with the provider on behalf of your organisation and paste the key here yourself; don't pass it on. Labels in the providers' consoles may change.",
      steps: {
        account: "Account",
        key: "Key",
        region: "Data location",
        cost: "Costs",
        dpa: "Data processing agreement",
      },
      bfl: {
        account: "Create an account for your organisation at dashboard.bfl.ai and buy credits (1 credit = 0.01 $).",
        key: "Under API keys, create a key, copy it and paste it below.",
        region:
          "The Academy uses the EU endpoint of Black Forest Labs (api.eu.bfl.ai), so requests are processed in the EU.",
        cost: "Billed per megapixel; one 16:9 picture of the Academy counts as 2 megapixels: FLUX.2 [pro] about 0.05 €, [max] and [flex] about 0.10 €, [klein] about 0.02 €. Pictures come with Content Credentials of Black Forest Labs.",
        dpa: "The data processing terms are part of the terms of the BFL API (bfl.ai/legal); file them with your records.",
      },
      openai: {
        account:
          "Create an organisation at platform.openai.com and add credit under Settings → Billing; GPT Image may need a verified organisation.",
        key: "In a project of its own for the Academy, create a key under API keys, copy it and paste it below.",
        region: "By default, OpenAI also processes requests outside the EU.",
        cost: "Per picture at the chosen quality: low about 0.02 €, medium about 0.07 €, high about 0.25 €. With OpenAI connected, its free moderation also checks the pictures of the other generators.",
        dpa: "Conclude the Data Processing Addendum at openai.com/policies/data-processing-addendum using the form linked there.",
      },
      gemini_image: {
        account:
          "Sign in at aistudio.google.com with a Google account of your organisation and enable billing for a Google Cloud project: the image models have no free tier, and in the EU only paid services may be used.",
        key: "Under Get API key, create a key in that project, restrict it to the Gemini API, copy it and paste it below.",
        region:
          "The Gemini API offers no choice of region; requests may be processed outside the EU. Every picture carries Google's invisible SynthID watermark.",
        cost: "Per 16:9 picture after Google's price list: Nano Banana Pro about 0.14 €, Nano Banana 3 about 0.06 €, Nano Banana 2 about 0.11 €, Nano Banana 2 Lite about 0.04 €.",
        dpa: "Paid use is governed by the Gemini API terms together with Google's data processing addendum; Google doesn't use prompts or pictures of paid use to improve its products.",
      },
      firefly: {
        account:
          "Adobe licenses Firefly Services by contract. If the Firefly API isn't offered in the Adobe Developer Console, ask your Adobe contact.",
        key: "In the Adobe Developer Console (developer.adobe.com/console), create a project, add the Firefly API with “OAuth Server-to-Server”, then copy the client ID and the client secret (“Retrieve client secret”) into the fields below.",
        region:
          "Adobe processes requests in its own cloud; your contract with Adobe says where. Every picture carries Adobe's Content Credentials, which the Academy keeps.",
        cost: "Adobe publishes no price per picture: enter what one picture costs your organisation under its contract.",
        dpa: "The data processing terms are part of your contract with Adobe; file them with your records.",
      },
      order: {
        title: "Order of the picture generators",
        intro:
          "Which connected generator makes a picture first. Photographs and covers follow one list, illustrations and diagrams the other; a generator that isn't in a list isn't used for that kind. Without an order of your own, the platform's applies.",
        photo: "Photographs and covers",
        drawing: "Illustrations and diagrams",
        own: "Your organisation's own order applies.",
        platform: "The platform's order applies.",
        notConnected: "not connected",
        up: "Up",
        down: "Down",
        remove: "Remove",
        add: "Add {provider}",
        save: "Save order",
        follow: "Use the platform's order",
        saved: "Order saved.",
      },
    },
    pexelsAbout:
      "Free photos for course covers from Pexels. The chosen photo is downloaded; the photographer is credited under the cover.",
    pexelsWhere: "Free at pexels.com/api: request an API key (no cost).",
    pixabayAbout:
      "Free photos for course covers from Pixabay. The chosen photo is downloaded; the photographer is credited under the cover.",
    pixabayWhere: "Free at pixabay.com/api/docs: your key is shown there once you're signed in.",
    heygenAbout:
      "Avatar videos from a script or template, the Video Agent (a video from a prompt and your documents) and translation into many languages.",
    heygenWhere: "In HeyGen: Settings → API → copy the API key.",
    heygenNote: "Free HeyGen accounts are for private use only. Use a paid plan for training.",
    synthesiaAbout:
      "Avatar videos from scripts and templates, free test videos with a watermark, and dubbing into many languages.",
    synthesiaWhere: "In Synthesia: Account → Integrations → API key. The API needs a paid plan that includes it.",
    notConnected: "Not connected",
    connectedAs: "Connected to {account}",
    connected: "Connected",
    keyHint: "Key {hint}",
    webhookOn: "Notifications on",
    webhookOff: "No notifications: finished videos are checked every few minutes.",
    apiKey: "API key",
    apiKeyReplace: "Enter a new key to replace the saved one.",
    apiKeyKeep: "Leave empty to keep the stored key; a new one replaces it.",
    connect: "Connect",
    replace: "Replace key",
    apply: "Apply",
    checking: "Checking with {provider}…",
    saved: "Connected. {provider} accepted the key.",
    disconnect: "Disconnect",
    disconnectConfirm:
      "Disconnect {provider}? Trainers can't make new videos with it until you connect it again. Videos already in the library stay.",
    disconnected: "{provider} was disconnected.",
  },
};

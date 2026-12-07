// Knowledge: conflicts, course sources, freshness, access, audiences, live use and privacy.

export default {
  conflicts: {
    title: "Contradictions",
    intro:
      "These documents on the same topic say different things. Fix them at their source, then mark the contradiction as resolved: staff are trained on what they say.",
    version: "Version {version}",
    changed: "Changed {date}",
    resolved: "Resolved",
    dismissed: "Not a contradiction",
  },
  courseSources: {
    notice:
      "Drafted by AI from your organisation's documents. Check every lesson against its sources and correct it before you publish the course.",
    label: "Sources:",
    changed: "changed since",
    gone: "no longer in the knowledge",
  },
  freshness: {
    summary:
      "{count, plural, one {# lesson stands} other {# lessons stand}} on sources that changed since they were written. Draft them again, or update them yourself and confirm they are current.",
    badge: "{count, plural, one {Sources changed (# lesson)} other {Sources changed (# lessons)}}",
    changed: "Source changed since:",
    gone: "Source no longer available:",
    revise: "Draft again from the sources",
    revising: "The lesson is being drafted again from the current sources…",
    ready: "A revised draft is ready. Check it before you apply it.",
    showDraft: "Show draft",
    hideDraft: "Hide draft",
    apply: "Apply",
    dismiss: "Dismiss",
    failed: "The revision failed: {error}",
    confirm: "Updated myself – mark as current",
    confirmHint: "Takes the sources as they are now; the notice closes.",
  },
  access: {
    intro:
      "Who may read a document comes from its source: groups, people, everyone, and labels. Here you decide which labels restrict reading, which teams stand for groups the portal can't place itself, and what trainers may see beyond their own permissions. Search, the AI companion and course drafts use only what a person may see.",
    groupsTitle: "Groups from the sources",
    groupsIntro:
      "Groups from Microsoft Entra and Google are matched with people automatically. For others (Confluence groups, SharePoint site groups, Windows groups without Entra), choose the teams whose members belong to them.",
    noGroups: "No groups yet: they appear once connectors report permissions.",
    labelsTitle: "Labels",
    labelsIntro:
      "Labels on documents, such as sensitivity labels. A label that restricts reading lets only people of the chosen teams read its documents, on top of the source's permissions.",
    noLabels: "No labels yet.",
    restricts: "Restricts reading",
    restrictsShort: "restricts",
    groupTeams: "Members of:",
    noTeams: "No teams yet: create them under Teams (or sync them from your directory).",
    clearedTeams: "Cleared:",
    addTeam: "Add team…",
    refresh: "Read everyone's groups again",
    refreshed: "{count, plural, one {# person is} other {# people are}} read again within the next minutes.",
    trainersTitle: "Trainers",
    trainersIntro:
      "Trainers see what their own permissions allow. Give them all knowledge, or the groups and labels of the areas they make training for.",
    noTrainers: "No trainers.",
    allKnowledge: "All knowledge",
    areas: "Areas:",
    addArea: "Add group or label…",
    checkTitle: "What does a person see?",
    resolve: "Read groups again",
    sees: "Reads {documents} of {total} documents; as a trainer {asTrainer}.",
    resolvedAt: "Groups read {time}.",
    notResolved: "Groups not read yet.",
    everyone: "Everyone",
    via: {
      email: "address",
      directory: "directory",
      team: "team",
      mapping: "assigned",
    },
    systems: {
      entra: "Entra",
      ad: "Windows",
      google: "Google",
      sharepoint: "SharePoint",
      confluence: "Confluence",
      purview: "Purview",
      email: "Email",
      domain: "Domain",
      org: "Organisation",
      drive_label: "Drive label",
    },
  },
  audience: {
    title: "Who may take this course",
    previewTitle: "Who could take it",
    openToAll: "Everyone in the organisation may read its sources.",
    restricted: "{people} of {total} people may read all its sources. Only they can be given the course.",
    labels: "label {names}",
    classes: "classes {names}",
  },
  live: {
    title: "Search the sources live",
    intro:
      "Searches what the sources hold right now, through their connectors (with the connectors' own access, so only here), and shows whether the Academy has each item yet.",
    placeholder: "Words to find in the sources…",
    search: "Search live",
    searching: "Searching the sources…",
    none: "Nothing found in this source.",
    noSources: "None of your sources can search live.",
    notHeld: "Not in the Academy yet",
    sync: "Sync now",
    syncRequested: "Sync requested",
    errors: {
      connector_offline: "The connector is offline.",
      connector_timeout: "The connector didn't answer in time.",
      source_denied: "The source refused the search.",
      not_supported: "This connector can't search live.",
      other: "The search failed in this source.",
      detail: "Details: {detail}",
    },
  },
  privacy: {
    process: {
      title: "How a document is checked",
      meta: "Seven steps, the same for every document",
      read: {
        title: "Read",
        text: "The file is read and its text lies sealed in the review area. Nothing searches it and no model reads it yet.",
      },
      filter: {
        title: "First cleaning",
        text: "Fixed patterns and the name finder on the platform's server take out names, e-mail addresses, phone numbers and the like. Only then does the analysis read the start and decide what kind of document it is.",
      },
      review: {
        title: "Your review model",
        text: "Where you set one, your own model reads the document again and finds what the filter missed; of a document about people it separates labels from values. In the protection mode it is required.",
        textManaged:
          "Your review model, your own or the one the platform hosts for you, reads the document again and finds what the filter missed; of a document about people it separates labels from values. In the protection mode it is required.",
      },
      understand: {
        title: "Understanding",
        text: "Your organisation's model gets only cleaned text, or of a document about people only its skeleton, and explains content and structure.",
      },
      check: {
        title: "Check before keeping",
        text: "If a value of the original appears in the result (a number, a date, a name, initials), nothing is kept as ready: the document waits under Review.",
      },
      state: {
        title: "State",
        text: "Ready: it is used. Review: a person releases it, has it read again or leaves it out. Left out: it isn't used, with the reason.",
      },
      tidy: {
        title: "Tidying up",
        text: "The raw text in the review area is deleted once the document is done, after seven days at most.",
      },
    },
    review: {
      title: "Your review model",
      meta: "A model on a server of your own (optional, required in the protection mode)",
      metaManaged:
        "A model on a server of your own or hosted by the platform for you (optional, required in the protection mode)",
      optional:
        "Optional: a model on a server of your own (vLLM, Ollama or llama.cpp) reads every document once more before anything else, finds people the filter missed and understands layouts the platform doesn't. A small model of 2–3 billion parameters, running on a CPU, is enough.",
      required: "The protection mode is on: documents are read only through your review model. Without it they wait.",
      url: "Address of the server",
      urlHint:
        "https only, with a key. Cloud vendors' APIs (OpenAI, Anthropic, Mistral, Azure OpenAI and the like) are refused.",
      model: "Model",
      modelHint: "As the server lists it, e.g. qwen3.5:2b.",
      key: "Key",
      keySet: "A key is set: leave the field empty to keep it.",
      declaration:
        "I confirm that this server belongs to our organisation or runs under its control, and that it gives no document text to third parties.",
      save: "Check and save",
      check: "Check again",
      remove: "Remove",
      seen: "Seen at {address}, certificate {certificate}",
      checked: "checked {time}",
      state: {
        ok: "Ready",
        changed: "Changed: confirm again",
        failed: "Not reachable",
      },
      server: {
        vllm: "vLLM",
        ollama: "Ollama",
        llamacpp: "llama.cpp",
      },
      managed: {
        badge: "Hosted by the platform",
        state: {
          ok: "Ready",
          changed: "Changed: the platform checks it",
          failed: "Not reachable: the platform takes care of it",
        },
        intro:
          "The platform hosts this review model for your organisation, as an additional service you ordered; that order sets out its terms. Its address and key stay with the platform; you see the model it uses.",
        use: "Use the review model the platform hosts",
        onHint: "On: it reads your documents before anything else. Your own settings below are locked and kept.",
        offHint:
          "Off: your own review model below serves, if you set one. You can switch the hosted one on again at any time.",
        offRequired:
          "The protection mode is on: without a review model your documents wait. Set up your own below or switch the hosted one on again.",
        set: "Set up by the platform {time}",
        switched: "switched {time} by {name}",
        locked:
          "Configured by the platform: these fields are read-only. Switch the hosted review model off to set up your own.",
        hidden: "Configured by the platform",
      },
    },
    protection: {
      title: "Protection mode",
      intro:
        "For organisations whose documents are always sensitive: clinics, practices, care services, law firms, tax advisers and other holders of professional secrets. In the protection mode documents are read only through your review model, and what is derived from case files waits for a person's approval. The operator switches it on after checking your declaration; the legal basis stays your organisation's.",
      state: {
        off: "Off",
        requested: "Requested: the operator checks it",
        on: "On",
        declined: "Declined",
      },
      requested: "Requested {time}",
      responsibility: "Organisation and responsibility",
      responsibilityHint: "Who asks, on whose behalf, your data protection contact.",
      purposeBasis: "Purpose and legal basis",
      purposeBasisHint: "What for, whose data, the basis under Art. 6 and the exception under Art. 9 GDPR, your DPIA.",
      contractFlow: "Contract and data flow",
      contractFlowHint: "Your processors, where your review model runs, where data lies, when it is deleted.",
      readiness: "Readiness",
      readinessHint: "Your review model tested, who approves documents, who may see what.",
      confirm:
        "I confirm that these statements are correct and that our organisation remains responsible for the lawfulness of its processing.",
      submit: "Ask for the protection mode",
    },
  },
};

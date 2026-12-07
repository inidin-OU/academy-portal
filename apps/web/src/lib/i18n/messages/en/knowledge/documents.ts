// Knowledge: browsing documents, review, topics, the map, search and passages.

export default {
  browse: {
    open: "Browse…",
    title: "Path",
    top: "Top",
    enter: "Open",
    choose: "Choose",
    chooseHere: "Choose this folder",
    empty: "No folders here.",
  },
  documents: {
    intro:
      "What the analysis found in each document. Only passages, summary and categories are kept; the original stays in its source.",
    empty: "No documents yet.",
    source: "Source",
    allSources: "All sources",
    statusLabel: "Status",
    allStatuses: "All statuses",
    allTopics: "All topics",
    allTypes: "All types",
    search: "Search titles",
    title: "Document",
    type: "Type",
    topics: "Topics",
    page: "Page {page} of {pages}",
    total: "{count, plural, one {# document} other {# documents}}",
    status: {
      awaiting_content: "Waiting for content",
      pending: "Waiting for analysis",
      processing: "Being read",
      quarantined: "Waits for approval",
      ready: "Ready",
      review: "To review",
      excluded: "Left out",
      skipped: "Skipped",
      failed: "Failed",
    },
    analysing: "Being analysed",
    queued: "In the queue for its analysis.",
    stage: {
      analysing: "Analysing: reading its start and cataloguing it.",
      people: "Removing the people it names.",
      structure: "Describing its layout, without the people in it.",
    },
    now: {
      awaiting_content: "Waits for its content: the source's next sync brings it.",
      pending: "In the queue for its analysis.",
      processing: "Being read now.",
      quarantined: "Waits for an administrator to approve the file.",
      ready: "Done: the search, courses and the knowledge bot use it.",
      readySearchOnly:
        "Done: only the search and the knowledge bot use it. A hit shows its passage with the names, read live from the source, to people who may read the original there.",
      review: "Waits for you: release it or leave it out.",
      excluded: "Left out: the search, courses and the bot don't use it.",
      skipped: "Not taken in.",
      failed: "Failed.",
    },
    why: {
      confidential:
        "The analysis took it for confidential (contracts, finances, security details and the like): release it for its source's audience, or leave it out.",
      restricted:
        "It has permissions of its own in its source that the connector can't report: release it for its source's audience, or leave it out.",
    },
    showDetails: "Show details",
    hideDetails: "Hide details",
    handling: {
      title: "Handling",
      intro:
        "How the portal treats this document from now on. Other than “Skip from now on”, a change has it analysed again.",
      auto: "Automatic",
      autoHint:
        "The rules decide: a document about people is left out, one that names people loses them, special categories go whole.",
      skip: "Skip from now on",
      skipHint:
        "Left out and not analysed again, also when it changes in its source. Ticked by itself when the rules leave a document out.",
      force: "Process anyway",
      forceHint:
        "Never left out for its people: they are removed from every passage (names, e-mail addresses, phone numbers …), passages on health, beliefs and the like still go whole, and the document gives a result.",
      search_only: "Search only",
      search_onlyHint:
        "Processed like “Process anyway”, but used only by the search and the knowledge bot, never by courses or the mentor. A hit shows its passage with the real names, read live from the source, to people who may read the original there.",
      byRules: "Set by itself: the rules left this document out. Choose another handling to have it read again.",
      skipNote:
        "It is skipped from now on, also when it changes in its source. Choose another handling under Handling to have it read again.",
      skipConfirm:
        "Skip this document from now on? Its passages are deleted, and it isn't analysed again until you choose otherwise.",
      searchOnlyConfirm:
        "Search only: people who may read the original in its source see its passages with the real names in the search and from the knowledge bot. Your organisation decides that this is right for this document. Go on?",
    },
    peopleRemoved: "Personal data removed: {kinds}. The subject matter stays.",
    oldRule:
      "Left out under the earlier rule, which left out every document naming a person. Read it again to apply today's rule: “Analyse again” for a connector's document, or upload it again.",
    removedKind: {
      names: "{count, plural, one {# name} other {# names}}",
      cells: "{count, plural, one {# table cell} other {# table cells}}",
      emails: "{count, plural, one {# e-mail address} other {# e-mail addresses}}",
      phones: "{count, plural, one {# phone number} other {# phone numbers}}",
      ibans: "{count, plural, one {# IBAN} other {# IBANs}}",
      logins: "{count, plural, one {# user name} other {# user names}}",
      special:
        "{count, plural, one {# passage on health, beliefs or the like} other {# passages on health, beliefs or the like}}",
    },
    cutPassages: "{count, plural, one {# passage} other {# passages}} over the limit per document weren't kept.",
    cut: {
      limit_storage:
        "Read in part: {count, plural, one {# passage} other {# passages}} past the organisation's storage weren't kept. A storage add-on makes room.",
      limit_rows:
        "Read in part: {count, plural, one {# row} other {# rows}} past the rows per sheet the platform reads weren't kept.",
      limit_pages:
        "Read in part: {count, plural, one {# passage} other {# passages}} past the pages per file the platform reads weren't kept.",
    },
    partial: "Read in part",
    copyProtected: "Copy-protected",
    copyProtectedHint:
      "A PDF that restricts copying, read after your organisation confirmed its rights to the content.",
    copyProtectedConfirm: "Confirm rights and read",
    copyProtectedQuestion:
      "Does your organisation have the right to use the content of “{title}” for its knowledge, although the PDF restricts copying? Because it is encrypted, it can't be checked for scripts or other active content. Your confirmation is recorded with your name.",
    gapPages: "On pages {pages}.",
    gap: {
      reader_partial:
        "The document reader finished only part of it: some pages or parts are missing (errors: {count}).",
      ocr_failed:
        "The text recognition (OCR) failed on part of it: the text of those pages is missing (errors: {count}).",
      pictures_unread:
        "Pictures not read: {count}. Past the most pictures per document, not describable, or no picture description is set up. Small icons and pictures that come back again and again (a logo on every slide) aren't counted.",
      pages_without_text: "Pages without text: {count}. Blank, or a scan the text recognition couldn't read.",
      pages_unknown: "Its pages couldn't be counted, so whether every page was read can't be checked.",
      notes_unread: "Slides whose speaker notes couldn't be read: {count}.",
      formulas_without_value:
        "Cells with a formula but no saved result: {count}. The Academy doesn't calculate formulas: open the file in its program, save it and send it again.",
    },
    progress: {
      bytes: "{done} of {total} read",
      bytesSoFar: "{done} read so far",
      rows: "Rows {done} of {total}",
      rowsSoFar: "{done} rows so far",
      pages: "Page {done} of {total}",
      pagesSoFar: "{done} pages so far",
    },
    structureOnly:
      "A document about people: only its structure is kept (its parts and fields and what they mean), no values and no people.",
    reason: {
      review_required:
        "Waits for your review model: the protection mode reads documents only through it. Set it under Data protection.",
      review_changed:
        "Waits: the address or certificate of your review model changed since it was confirmed. Confirm it again under Data protection.",
      review_failed:
        "Waits: your review model isn't reachable. No other model reads it in its place; it is tried again shortly.",
      review_managed_changed:
        "Waits: the server of the review model the platform hosts for you changed. The platform checks it; meanwhile you can switch it off under Data protection and use your own.",
      review_managed_failed:
        "Waits: the review model the platform hosts for you isn't reachable. No other model reads in its place; it is tried again shortly.",
      protection_review: "Protection mode: only the structure was kept; a person approves it before it is used.",
      review_expired:
        "Waited seven days for its analysis: its text was deleted. It is read again on the source's next sync.",
      structure_leak:
        "The description of the structure seems to repeat a value from the original. Check it before it is used.",
      structure_unrecognised:
        "Left out: a document about people whose layout couldn't be recognised safely. Neither its text nor a description is kept.",
      people_partial:
        "People were removed, but the document is longer than the search for them reached. Check it before it is used.",
      personal_data:
        "Left out: it is about people (an application, a personnel file, a review and the like). Neither its text nor a summary is kept.",
      excluded_by_admin: "Left out by an administrator.",
      skipped_by_admin: "Skipped by an administrator: it isn't analysed again, also when it changes in its source.",
      content_type_unsupported: "This kind of content isn't processed yet.",
      file_type_unsupported: "This file type can't be read.",
      file_type_mismatch: "The file's content isn't what its name says, so it wasn't read.",
      table_unreadable: "The table couldn't be read: its content isn't a valid sheet (or it declares a document type).",
      table_reader_failed:
        "The platform's table reader failed on this file; the file itself isn't the cause. The platform's operator sees why in the log.",
      table_too_large: "The table is too large to read within the platform's memory and time.",
      unpacked_too_large: "The file unpacks into more than the platform allows, so it wasn't read.",
      image_too_large: "The picture has more pixels than the platform allows, so it wasn't read.",
      active_content:
        "The file carries something that runs or launches (macros, scripts, embedded programs), so it wasn't read.",
      malware_found: "The malware scanner found malware in the file. It was deleted unread.",
      scanner_unavailable: "The malware scanner wasn't available; the file is read on the next sync.",
      no_speech_recognition:
        "The organisation has no speech recognition of its own connected, so the recording wasn't heard. Connect one under Integrations → AI.",
      media_too_long: "The recording is longer than the platform allows, so it wasn't read.",
      instructions_suspected:
        "Its text seems to give instructions to an AI, or hides text a reader does not see. Check it before it is used.",
      unreadable: "The file could not be read.",
      encrypted:
        "The file is encrypted or protected by a password, so it wasn't read. Save it without protection and upload it again.",
      ocr_failed: "The text recognition (OCR) failed on this file, so nothing of it was read.",
      reader_unavailable: "The document reader wasn't available; it is read again on the next sync.",
      empty: "The document has no text.",
      refused: "The analysis was refused.",
      bad_analysis: "The analysis gave no usable result.",
      analysis_failed: "The analysis failed.",
      analysis_retrying: "An analysis attempt failed; it is tried again in a few minutes.",
      analysis_timeout_retrying:
        "The language model took too long to answer; the analysis is tried again in a few minutes.",
      analysis_timeout:
        "The analysis ran into its time limit again and again and was given up. Check the review model or language model, then have the document analysed again.",
      budget_exhausted: "The organisation's AI budget for today is used up; the analysis goes on tomorrow.",
      ai_not_connected:
        "Waiting for a language model: the analysis starts once an administrator connects one under Integrations.",
      not_delivered:
        "The connector couldn't deliver it (see the source's last sync); it is asked for again when it changes, or analyse it again.",
      limit_documents: "Your organisation's document limit is reached; it is taken on a later sync once there is room.",
      limit_storage: "Your organisation's storage limit is reached; it is taken on a later sync once there is room.",
      limit_file_reads: "Today's files to read are used up; it is read on a later sync.",
      copy_protected:
        "The PDF is encrypted and may only restrict copying. It can't be checked for scripts or other active content because it is encrypted. It is read once an administrator confirms that your organisation may use its content (an upload: once it is uploaded again with that confirmation); if it needs a password to open, it stays out.",
    },
    types: {
      policy: "Policy",
      process: "Process",
      guide: "Guide",
      product: "Product",
      faq: "FAQ",
      onboarding: "Onboarding",
      training: "Training",
      minutes: "Minutes",
      template: "Template",
      other: "Other",
    },
    value: { high: "High", medium: "Medium", low: "Low", none: "None" },
    sensitivityLevel: { internal: "Internal", confidential: "Confidential", personal: "Personal" },
    noSummary: "No summary.",
    trainingValue: "Training value",
    sensitivity: "Sensitivity",
    restricted: "Permissions",
    restrictedYes: "Has permissions of its own in the source",
    department: "Department",
    validity: "Valid",
    version: "Version",
    validityProposed: "Read by the AI and not yet confirmed: it has no effect until you confirm it",
    validityConfirmed: "Confirmed",
    validityEdit: "Confirm version and validity",
    validityFrom: "Valid from",
    validityUntil: "Valid until",
    validityVersion: "Version",
    validityConfirm: "Confirm",
    validityCancel: "Cancel",
    language: "Language",
    passages: "Passages",
    duplicate: "Duplicate",
    duplicateYes: "The same text is in another document",
    nearDuplicate: "Almost the same",
    nearDuplicateOf: "Almost the same text as “{title}”",
    readers: "Readers (from the source)",
    labels: "Labels",
    accessUnknown: "Not given by the source: the source's audience applies",
    modified: "Changed",
    analysed: "Analysed",
    original: "Original",
    release: "Release",
    exclude: "Leave out",
    excludeConfirm: "Leave this document out? Its passages are deleted.",
    reanalyse: "Analyse again",
    reread: "Read again",
    rereadConfirm:
      "Read this document again from its source, from the start? Whatever runs for it now stops, and it is analysed anew (with your organisation's AI).",
    viewOriginal: "View original",
  },
  review: {
    intro:
      "Confidential documents and those with permissions of their own in their source wait here. Release them for their source's audience, or leave them out.",
    empty: "Nothing to review.",
  },
  topics: {
    intro:
      "The analysis proposes a topic structure. Edit it, then confirm it: confirmed topics become your organisation's skills, which lessons and learning paths use, and documents are filed under them.",
    proposedTitle: "Proposed",
    proposedIntro: "Rename, nest, merge or delete proposals, then confirm them.",
    noProposals: "No proposals.",
    confirmedTitle: "Confirmed",
    noConfirmed: "No confirmed topics yet.",
    confirm: "Confirm all",
    confirmed:
      "{count, plural, one {# topic confirmed} other {# topics confirmed}}. Documents are being filed under them.",
    propose: "Propose again",
    proposalAsked: "A proposal is being made from the documents analysed so far.",
    proposing: "A topic structure is being proposed…",
    filing: "Documents are being filed under the confirmed topics…",
    documents: "{count, plural, =0 {no documents} one {# document} other {# documents}}",
    name: "Name",
    parent: "Under",
    noParent: "Top level",
    mergeInto: "Merge into",
    merge: "Merge",
    deleteConfirm: "Delete the topic {name}? Its documents stay.",
    add: "New topic",
    addButton: "Add",
  },
  map: {
    title: "Knowledge map",
    totals:
      "{documents, plural, one {# document} other {# documents}}: {ready} ready, {review} to review, {excluded} left out",
    usage: "AI this month: {tokens} tokens in {calls} calls",
    documents: "{count, plural, one {# document} other {# documents}}",
    highValue: "{count} with high training value",
    review: "{count} to review",
    conflicts: "{count, plural, one {# contradiction} other {# contradictions}} between documents",
    fresh: "{percent} % current",
    unfiled: "{count, plural, one {# document is} other {# documents are}} under no topic.",
  },
  search: {
    onlySource: "only source “{name}”",
    fromSource: "Source: {name}",
    names: {
      live: "Names read live from the source for you; the Academy doesn't keep them.",
      hidden: "Names removed: the source doesn't say who may read it, you aren't among them, or it didn't answer.",
    },
    showAll: "Show the whole passage",
    showLess: "Show less",
    label: "Search the knowledge",
    placeholder: "Search passages by words or meaning…",
    search: "Search",
    searching: "Searching…",
    hybrid: "Found by words and by meaning.",
    textOnly: "Found by words only (set up embeddings under Integrations to search by meaning).",
    none: "Nothing found in released documents.",
    matchedBy: {
      text: "Words",
      vector: "Meaning",
      both: "Words and meaning",
    },
    pick: "Use",
    picked: "Chosen",
  },
  passages: {
    title: "Stored passages ({count})",
    intro:
      "What the portal keeps of this document, in full and in order – to check that every row and page arrived. Reading them is recorded.",
    number: "Passage {n}",
    more: "Load more",
    download: "Save all as a text file",
  },
};

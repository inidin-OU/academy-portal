/** Approval of the live providers (ADR 0311): Manage → Integrations → AI, and the note where a live mode is closed. */
export default {
  title: "Approval of the live providers",
  intro:
    "In a live mode the provider hears the person as they speak. The connection goes through our servers, so the provider doesn't see their IP address. A live mode that runs with your organisation's own provider account is offered only once you have recorded here its legal basis, the data processing agreement and the transfer basis. Until then it stays closed for your people.",
  platformNote: "Live modes on the platform's AI (for the platform's own learners) are approved by the platform team.",
  modes: {
    live_conversation: "Live conversation",
    live_transcription: "Real-time recognition",
    live_tutor: "Live tutor",
    presenter: "Presenter",
  },
  modeHints: {
    live_conversation: "Speech-to-speech in the companion and the language trainer (OpenAI Realtime).",
    live_transcription: "Text appears while the person speaks in the conversation mode (Mistral).",
    live_tutor:
      "The talking avatar in a course. LiveAvatar only shows the avatar and hears nobody; the voice that hears and answers is the live conversation's (OpenAI Realtime), which needs its own entry.",
    presenter:
      "The avatar that presents a presentation. LiveAvatar only shows the avatar and hears nobody; the voice that hears and answers is the live conversation's (OpenAI Realtime), which needs its own entry.",
  },
  providers: { openai: "OpenAI", mistral: "Mistral", liveavatar: "LiveAvatar (HeyGen)" },
  approved: "Approved",
  blocked: "Closed",
  reviewDue: "Review due",
  record: "Add entry",
  edit: "Change",
  remove: "Remove",
  removeConfirm: "Remove this entry? The live mode closes at once for your people.",
  cancel: "Cancel",
  save: "Save",
  saving: "Saving…",
  saved: "Saved. The live mode is open.",
  removed: "Removed. The live mode is closed.",
  legalBasis: "Legal basis",
  legalBasisHint:
    "For example: Art. 6(1)(b) GDPR for the live conversation the person starts; your own basis for your staff.",
  dpaReference: "Data processing agreement",
  dpaReferenceHint: "Its name, date and where it is filed.",
  transferBasis: "Transfer outside the EU/EEA",
  transferBases: {
    eu_only: "None: processed in the EU/EEA only",
    adequacy: "Adequacy decision (e.g. EU-US Data Privacy Framework)",
    scc: "Standard contractual clauses (Art. 46)",
    other: "Another safeguard (Art. 46)",
  },
  transferDetails: "Entity and product covered",
  transferDetailsHint:
    "The company that receives the data and the service the basis covers, e.g. the certified entity in the DPF list; for EU only, where it is processed.",
  dataFlows: "Data flows",
  dataFlowsHint: "What goes to the provider (audio, transcript), how long it is kept, whether it is used for training.",
  reviewOn: "Review on (optional)",
  recordedBy: "Recorded by {name} on {date}",
  recordedOn: "Recorded on {date}",
  updatedBy: "Last changed by {name} on {date}",
  updatedOn: "Last changed on {date}",
  reviewOnValue: "Review on {date}",
  /** Where a live mode is closed. */
  closed: {
    live_conversation: "The live conversation isn't available yet. The conversation goes on turn by turn.",
    live_transcription: "Real-time recognition isn't available yet.",
    live_tutor: "The live tutor isn't available yet.",
    presenter: "The presenter isn't available yet.",
  },
  recordInPortal: "Record its approval under Manage → Integrations → AI.",
  recordInConsole: "The platform's entry is recorded in the admin console (AI → Live providers).",
};

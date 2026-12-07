/** The AI functions an organisation switches off one by one, and the text that informs its people (ADR 0291). */
export default {
  switches: {
    title: "AI functions that assess people",
    intro:
      "These AI functions estimate a person's level or give feedback on their language. Placement and language feedback are on until you switch them off here. Learning evidence is off until you switch it on with a confirmation. While a function is off, nobody in your organisation can use it, and the portal hides it.",
    placement: "Placement",
    placementHint:
      "Estimates a person's language level from a short conversation, and their level for a learning wish from a short quiz.",
    evidence: "Learning evidence",
    evidenceHint:
      "Notes what a person managed in a language practice session. After enough of it, their level in the language trainer rises. It is recorded only for people who switch it on for themselves in the language trainer, and never shown to anyone else. Off: sessions end with a summary only.",
    language_feedback: "Language feedback",
    language_feedbackHint:
      "Feedback on spoken answers to speaking tasks, on the pronunciation of a sentence, and after a language conversation.",
    on: "On",
    off: "Off",
    note: "Free learners of the platform who take your courses use the platform's AI; these switches don't apply to them. Not legal advice: whether a function is high-risk under the EU AI Act is described in the handbook.",
  },
  evidence: {
    title: "Switch learning evidence on",
    intro:
      "Learning evidence evaluates people automatically and over time: that is profiling (GDPR Art. 4(4)). Before you switch it on, your organisation documents why it uses it, on which legal basis, and how it classifies the risk, including whether the EU AI Act counts it as high-risk where you use it and whether a data protection impact assessment (GDPR Art. 35) is needed. The result may only serve the person's own practice, never access, grades or decisions about their employment. Not legal advice.",
    confirm:
      "I confirm that our organisation has documented the purpose, the legal basis and the risk classification of learning evidence.",
    note: "Where it is documented",
    noteHint:
      "For example: record of processing activities, entry 12; risk assessment of 3 November 2026. At least 10 characters. Kept with the switch and in the audit log.",
    switchOn: "Switch on",
    documented: "Documented: {note} (confirmed by {name} on {date})",
    someone: "an administrator",
  },
  staffEstimate: {
    title: "Learning estimates in the skill matrix",
    intro:
      "From quiz answers and practice, the learning model estimates how well each person masters a skill. Others see only the part that no AI wrote or judged: administrators and HR in the skill matrix, managers for their own people, trainers as an average in course analytics, and your organisation in its exports. It is on until you switch it off, but others see it only once an administrator or HR confirms that your organisation doesn't use it to evaluate its people's performance. Each person always sees their own estimate.",
    shown: "Shown to administrators, HR, managers and trainers. Confirmed by {name} on {date}.",
    unconfirmed: "On, but not shown yet: nobody has confirmed its purpose.",
    off: "Off: nobody sees it except the person.",
    confirm:
      "I confirm that our organisation doesn't use the learning estimate to evaluate the performance or behaviour of its people, or for decisions about their employment (EU AI Act, Annex III No. 4(b)). It serves their learning only.",
    confirmHint: "Your confirmation is kept with the switch and in the audit log, with your name and the time.",
    show: "Confirm and show",
    switchOff: "Switch off",
    someone: "an administrator",
    note: "Switching off hides the estimates from everyone except the person; it doesn't delete them, and each person's learning path keeps using them. Not legal advice.",
  },
  inform: {
    title: "Inform your employees",
    picked: "Text for your employees: {count, plural, one {# function} other {# functions}}",
    intro:
      "Tell people before they use AI functions at work (EU AI Act, Art. 26(7), where it applies). This text is made from the system cards in the handbook and lists, for each function, what it processes and who receives it: the providers you connected. Tick what your organisation uses, say whom people can ask, then copy the text and adapt it. Not legal advice.",
    include: "Functions in the text",
    switchedOff: "switched off",
    contact: "Whom people can ask, or tell that they object",
    contactPlaceholder: "e.g. HR team, hr@example.com",
    textLabel: "Text to copy",
    copy: "Copy text",
    copied: "Copied.",
    text: {
      heading: "AI in our learning platform",
      intro: "Our organisation uses these AI functions in its learning platform:",
      item: "{name}: {does} Answered by {serves}.",
      /** Per function (ADR 0318): what it processes and who receives it. */
      processing: "Data: {data}. Recipients: {recipients}.",
      recipientsLocal: "nobody outside the learning platform; it runs on its own server",
      recipientsNone: "no provider yet: none is connected for it",
      recipientsUnknown: "the providers we connected for it",
      ownServer: "our own AI server",
      processor:
        "The learning platform is run for us by {company} as our processor. The providers named above process data under their own data processing terms; their privacy notices say where.",
      assesses:
        "Placement, learning evidence and language feedback estimate your level or comment on your language. They are starting points for your own practice, not grades: they decide no access, no grade and nothing about your employment. A placement runs only when you start it. Learning evidence is recorded only if you switch it on yourself in the language trainer.",
      data: "What you type or say into an AI function is sent to the AI provider that answers it. The AI can be wrong: check important answers.",
      contact: "Questions, or if you object to an AI function: {contact}.",
      contactMissing: "[whom to ask]",
      more: "Each function is described in the handbook page “AI functions and system cards”.",
    },
    /** What a function processes, in the processing list (ADR 0318). */
    data: {
      input: "what you type or say to it",
      conversation: "the conversation",
      course_material: "passages of the course material",
      companion_notes: "the notes it keeps about your learning, which you can see and delete",
      level_goal: "your level and the session's goal",
      weak_topics: "the topics you find hard",
      voice: "your voice",
      speaking_tries: "your recorded speaking tries",
      answers: "your quiz and practice answers",
      documents: "our documents you may read",
      chat_messages: "your messages in Teams or Slack",
      brief_sources: "the author's brief and sources",
      board_slides: "the board or slides you work on",
      media_input: "prompts, scripts and texts to translate",
      open_questions: "questions left open in a live session",
      lab_workspace: "the lab's made-up mails, appointments, contacts and files it works with",
    },
  },
  serves: {
    organisation: "our organisation's AI providers",
    platform: "the platform's AI providers",
    by_account: "our organisation's AI providers",
    local: "the learning platform itself, without an AI provider",
  },
  cards: {
    companion: {
      name: "AI learning companion",
      does: "Answers questions about courses and lessons, helps plan what to learn and suggests courses.",
    },
    practice: {
      name: "Practice questions",
      does: "Writes practice questions on a person's weak spots from the course material. The answers are checked against the stored solution, not by the AI.",
    },
    language_partner: {
      name: "Language partner",
      does: "Practises conversations in a language, in writing or by voice, and sums up each session with its new words.",
    },
    placement: {
      name: "Placement",
      does: "Estimates a person's language level from a short conversation, and their level for a learning wish from a short quiz, only when the person starts it. The result sets their private practice level only.",
    },
    evidence: {
      name: "Learning evidence",
      does: "Notes what a person managed in a language practice session. After enough of it, their level in the language trainer rises. Only for people who switch it on themselves; private to them.",
    },
    language_feedback: {
      name: "Language feedback",
      does: "Gives feedback on spoken answers to speaking tasks, on the pronunciation of a sentence and after a language conversation.",
    },
    speech: {
      name: "Speech input and output",
      does: "Turns speech into text for dictation and conversations, and reads texts aloud.",
    },
    knowledge: {
      name: "Knowledge sources",
      does: "Reads and sorts the organisation's documents, points out contradictions, and lets the AI learning companion answer from the documents a person may read.",
    },
    knowledge_bot: {
      name: "Knowledge bot in Teams and Slack",
      does: "Answers questions in a personal chat in Microsoft Teams or Slack from the organisation's knowledge sources.",
    },
    course_factory: {
      name: "Course factory",
      does: "Drafts topic kits, course outlines and lessons for authors and checks them, some checks by a second AI provider. People decide what is published.",
    },
    creative_assistants: {
      name: "Canvas and slide assistants",
      does: "Suggest content for Creative Space canvases and slides, and scripts for presentation videos. The person uses or discards what they suggest.",
    },
    live_tutor: {
      name: "Live tutor",
      does: "The live tutor and presenter send microphone audio and authorised course or slide context through our relay to OpenAI Realtime. LiveAvatar receives the generated speech to render the avatar, not the microphone stream or course/slide context; an answer can still contain personal information. The voice uses the organisation's AI for its members and the platform's AI for free learners. Separately, the organisation's text model drafts answers to open live questions for moderator approval.",
    },
    media: {
      name: "Media generation",
      does: "Makes pictures, avatar videos, narration and translations with the accounts the organisation connected (for example HeyGen, Synthesia, FLUX, DeepL).",
    },
    workplace_agent: {
      name: "Workplace lab agent",
      does: "An AI agent in workplace lab sessions that reads and writes the lab's made-up mails, appointments, contacts and files with tools, as a learner asks it to. It runs only in a session the learner starts, on the AI of the organisation that runs the course. Each call is kept encrypted in the lab project's AI log, which the learner, the project's editors and the class's trainers can read; it is deleted with the project.",
    },
    adaptive: {
      name: "Adaptive learning path",
      does: "Estimates from quiz answers how well a person masters each skill, and suggests what to learn next. A statistical model, not a language model. For a person who objects to the evaluation of their learning, no estimate is made, and earlier ones are shown to nobody else.",
    },
  },
};

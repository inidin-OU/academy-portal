/** Speaking to the AI: dictation into its input fields (ADR 0193). */
export default {
  dictate: "Dictate",
  stop: "Stop and use what I said",
  working: "Recognising speech…",
  listening: "Listening…",
  dismiss: "Close",
  readAloud: "Read aloud",
  stopReading: "Stop reading",
  readFailed: "This couldn't be read aloud. Please try again.",
  speechLimit: {
    self: "The assistants speak {language} with you only where OpenAI or Azure reads their answers aloud. Where neither is set up, they talk with you in English.",
    person:
      "The assistants speak {language} with this person only when your organisation's AI providers include OpenAI or Azure for speech. Otherwise they speak English with them.",
    people:
      "The assistants speak {language} only when your organisation's AI providers include OpenAI or Azure for speech. Otherwise they speak English with these people.",
    setup: "Open AI providers",
  },
  errors: {
    minutes: "Today's minutes for speaking with the AI are used up.",
    denied: "The microphone isn't allowed. Allow it in your browser's settings for this site.",
    noMic: "No microphone was found.",
    unsupported: "This browser can't record from the microphone.",
    nothingHeard: "Nothing was heard. Speak after tapping the microphone.",
    notUnderstood: "That wasn't understood. Please try again.",
    failed: "The speech recognition isn't answering right now. Please try again.",
    limit: "Today's AI requests are used up, or you dictated a lot in a short time. Please try again later.",
    unavailable: "No speech recognition is set up for you any more.",
  },
  settings: {
    minutes: "Speaking with the AI today: {used} of {limit} minutes used.",
    minutesUnlimited: "Speaking with the AI today: {used} minutes.",
    title: "Dictation",
    available:
      "The AI's input fields have a microphone button: tap it, speak, and what you said appears as text. The recording is not kept.",
    aiNotOffered: "Your organisation doesn't offer you the AI, so there is no dictation either.",
    noRecognition:
      "Your organisation hasn't set up speech recognition, so there is no dictation yet. Administrators set it up under Manage → Integrations → AI.",
    noRecognitionPlatform: "The platform has no speech recognition set up yet, so there is no dictation.",
    autoSend: "Send right after dictating",
    autoSendHint: "Otherwise the text first appears in the field and you send it yourself. Applies on this device.",
  },
  /** Before the microphone sends anything the first time (ADR 0292): who hears the person, what is sent. */
  notice: {
    title: "Before you speak",
    what: "What you say into the microphone is sent to {providers}, which turns it into text or answers you.",
    whoseOrganisation: "Your organisation chose this provider.",
    whosePlatform: "The platform chose this provider.",
    live: "A live conversation goes through our servers: the provider hears you, but doesn't see your IP address. Some providers work outside the EU, for example in the USA.",
    kept: "The portal doesn't keep your recording. Only in language courses you can choose to keep your speaking tries for 30 days. Please don't say anything you wouldn't write down.",
    avatar:
      "The live avatar runs with {providers} (USA). Everything goes through our servers, so no provider sees your IP address. LiveAvatar only shows the avatar and doesn't hear you; your voice goes to OpenAI, which turns it into text and answers.",
    ownServer: "an own speech server",
    continue: "Continue",
    privacy: "Privacy notice",
    who: "Who hears you: {providers}.",
    showAgain: "Show the notice",
  },
  /** Whose speech recognition turns captions and recordings into text (ADR 0318). */
  recognition: {
    organisation: "your organisation's speech recognition",
    platform: "the platform's speech recognition",
  },
  admin: {
    minutes: "Minutes a day per person in the conversation mode",
    minutesHint: "How long each person may speak with the AI each day. Empty: no limit.",
    saved: "Saved.",
  },
  conversation: {
    title: "Conversation",
    start: "Speak with the companion",
    stop: "End the conversation",
    /** A conversation going on in another of the companion's areas (ADR 0219 addendum). */
    runningIn: "Conversation running: {area}",
    back: "Back",
    running: "A conversation is running",
    listening: "Listening …",
    thinking: "Thinking …",
    speaking: "Speaking … (just talk to interrupt)",
    ended: "The conversation has ended.",
    /** It ended after a long silence (ADR 0219 addendum). */
    endedQuiet: "The conversation ended because nobody spoke for a while. Tap the headset to go on.",
    stillThere: "Are you still there? Just go on speaking when you're ready.",
    voiceOff: "The answer continues in writing only.",
    minutesLeft: "{left} min left today",
    agent: "Talk live",
    turns: "Talk turn by turn",
    live: "Live",
    liveFailed: "The live conversation didn't work; it goes on turn by turn.",
    agentHint: "Live: the model hears and speaks itself; it doesn't look into your course material for each question.",
  },
};

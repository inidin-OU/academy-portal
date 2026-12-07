export default {
  skip: "Skip",
  back: "Back",
  next: "Next",
  notSure: "Not sure yet – show me around",
  done: "Let's go",
  openHelp: "Open help",
  hello: {
    title: "Welcome, {name}!",
    admin: "You manage this Academy: people, settings, sales and connected services.",
    adminInternal: "You manage this Academy: people, settings and connected services.",
    instructor:
      "You teach here: you create courses, record videos, hold live sessions and follow how your learners are doing.",
    learner: "You learn here: your courses, live sessions, an AI learning companion and people to learn with.",
    learnerNoCompanion: "You learn here: your courses, live sessions and people to learn with.",
    intro:
      "In a minute we'll show you where everything is. You can skip this at any time and open it again under Help.",
  },
  /** The notice not to enter sensitive information (ADR 0349): a wizard step, or a dialog until confirmed. */
  notice: {
    title: "Before you start",
    dialogTitle: "Before you go on",
    text: "Please don't enter sensitive information about yourself or others, for example about health, religion or political views. That goes for conversations with the AI learning companion or mentor, and for posts, messages and tickets.",
    ai: "What you type into AI functions leaves the Academy and goes to the AI provider that answers, which processes it under a data processing agreement.",
    privacy: "Read the privacy policy",
    understood: "I understand",
    continue: "Continue",
    signOut: "Sign out",
  },
  goal: {
    title: "What would you like to do first?",
    hint: "Pick one – we'll take you there at the end. You can do everything else later.",
  },
  about: {
    title: "A little about you",
    hint: "Optional. The AI learning companion uses this to pitch its explanations at the right level. You can change it any time under My account.",
    hintNoCompanion:
      "Optional. It helps pitch explanations at the right level for you. You can change it any time under My account.",
    level: "How well do you know your subject?",
    levelNone: "I'd rather not say",
    interests: "What interests you?",
    interestsHint: "For example: first aid at work, leading a team, Excel.",
  },
  tour: {
    title: "How the Academy is laid out",
    learn: {
      title: "Learn (menu on the left)",
      text: "My courses, live sessions, the AI learning companion, mentoring and groups.",
      textNoCompanion: "My courses, live sessions, mentoring and groups.",
    },
    teach: {
      title: "Teach",
      text: "Courses you create and edit, the Studio, classes and insights into your learners' progress.",
    },
    studio: {
      title: "Studio",
      text: "Record your screen or camera, build presentations, make AI avatar videos and translate texts and documents.",
    },
    manage: {
      title: "Manage",
      text: "People and roles, your organisation, sales & payments, integrations and security.",
      textInternal: "People and roles, your organisation, integrations and security.",
    },
    search: {
      title: "Search (at the top)",
      text: "Finds courses, lessons and what was said in videos. Ctrl+K takes you there from anywhere.",
    },
    account: {
      title: "Your picture (top right)",
      text: "Profile, sign-in & security, AI assistants, your data, the language and signing out.",
    },
    help: {
      title: "Help (bottom of the menu)",
      text: "Step-by-step guides for every page, with pictures, and this introduction again.",
    },
  },
  goals: {
    "start-course": {
      title: "Start my course",
      text: "Your courses, where you left off.",
      go: "Go to my courses",
    },
    "ask-ai": {
      title: "Ask the AI companion",
      text: "Questions about your course, any time.",
      go: "Ask the AI companion",
    },
    live: {
      title: "Join a live session",
      text: "Scheduled sessions with your trainers.",
      go: "See live sessions",
    },
    mentoring: {
      title: "Find a mentor",
      text: "Book time with someone experienced.",
      go: "Find a mentor",
    },
    groups: {
      title: "Learn with others",
      text: "Groups with shared notes and discussions.",
      go: "Go to groups",
    },
    "create-course": {
      title: "Create a course",
      text: "Modules, lessons, quizzes and videos.",
      go: "Create a course",
    },
    record: {
      title: "Record a video",
      text: "Screen, camera or both, right in the browser.",
      go: "Open the recorder",
    },
    presentation: {
      title: "Build a presentation",
      text: "Slides on a canvas, or upload a PDF or PowerPoint.",
      go: "Open presentations",
    },
    class: {
      title: "Set up a class",
      text: "Group learners and assign courses with due dates.",
      go: "Go to classes",
    },
    invite: {
      title: "Invite my team",
      text: "Add trainers and learners, one by one or from a list.",
      go: "Invite people",
    },
    organisation: {
      title: "Set up my organisation",
      text: "Name, catalog address and how you appear.",
      go: "Open organisation settings",
    },
    sell: {
      title: "Sell courses online",
      text: "Connect Stripe, set prices, publish a catalog.",
      go: "Set up sales",
    },
    integrations: {
      title: "Connect services",
      text: "DeepL, HeyGen, Synthesia, LiveAvatar, learning platforms.",
      go: "Open integrations",
    },
  },
};

export default {
  notes: {
    title: "My notes",
    subtitle: "Every note you've taken in your courses, also in courses you've finished. Only you see them.",
    search: "Search my notes",
    course: "Course",
    allCourses: "All courses",
    export: "Download as Markdown",
    fileName: "my-notes",
    open: "Open in the lesson",
    empty: "No notes yet. Take notes in a lesson with “My notes” in the side panel; they all show up here.",
    count: "{count, plural, =0 {No note matches} one {# note} other {# notes}}",
  },
  classes: {
    creative: "Creative Space of the class",
    openTitle: "Open classes",
    openHint: "Public classes of this organisation you can join.",
    viaCourse: "Joined by enrolling in the course “{course}”.",
    join: "Join class",
    title: "My classes",
    subtitle: "The classes you belong to: their courses, your progress in them, and who learns with you.",
    empty: "You're not in a class yet. Your trainer or organisation adds you to one.",
    youTeach: "You teach",
    teachers: "With {names}",
    learnerCount: "{count, plural, one {# learner} other {# learners}}",
    courseCount: "{count, plural, one {# course} other {# courses}}",
    courses: "Courses of the class",
    coursesTab: "Courses",
    peopleTab: "People",
    noCourses: "No courses have been assigned to this class yet.",
    done: "Done",
    overdue: "Overdue",
    percent: "{percent} % done",
    due: "due {date}",
    teachersTitle: "Teachers",
    learnersTitle: "Learners ({count})",
    you: "You",
    group: {
      title: "Start a study group",
      hint: "Work on your courses together: a group has shared documents and a chat. Who you pick joins straight away.",
      name: "Name of the group",
      defaultName: "Study group {name}",
      description: "Study group from the class {name}",
      who: "Who joins",
      create:
        "{count, plural, =0 {Start the group} one {Start the group with # person} other {Start the group with # people}}",
    },
  },
  downloads: {
    title: "Downloads",
    subtitle: "Every file you have from your courses, live sessions and mentoring, in one place.",
    empty:
      "No files yet. Handouts of your courses, files shared in live sessions you took part in and files in your mentoring land here.",
    search: "Search files",
    from: "Source",
    allSources: "All sources",
    count: "{count, plural, =0 {No file matches} one {# file} other {# files}}",
    by: "from {name}",
    sources: {
      course: "Course",
      live: "Live session",
      mentoring: "Mentoring",
    },
    handouts: {
      title: "Handouts",
      editorHint:
        "Files for the course's learners to download: worksheets, slides as PDF, checklists. They also find them under Downloads.",
      add: "Add files",
      uploading: "Uploading … {percent} %",
      none: "No handouts yet.",
      deleteConfirm: "Delete “{name}”? You can restore the file from the trash for 30 days, administrators for 60.",
      tooLarge: "“{name}” is larger than 100 MB.",
    },
  },
  courses: {
    title: "My courses",
    search: "Search my courses",
    noMatch: "No course matches your search.",
    subtitle:
      "Everything you're learning, everything you've finished, and an archive of courses that are no longer open to you.",
    tabs: {
      active: "In progress",
      done: "Finished",
      archived: "Archive",
    },
    empty: {
      active: "No course in progress. Courses assigned to you or open to everyone in your organisation show up here.",
      done: "You haven't finished a course yet.",
      archived: "Nothing in the archive.",
    },
    notOpen: "No longer available",
    completedOn: "Finished on {date}",
    lastActive: "Last worked on {date}",
    notStarted: "Not started yet",
    notes: "{count, plural, one {# note} other {# notes}}",
    archiveHint:
      "These courses were archived or are no longer assigned to you. Your notes on them stay yours: you find them under Notes.",
  },
  agents: {
    title: "Connect your own AI agent",
    intro:
      "Use Claude, Codex, ChatGPT or another AI agent that speaks MCP with your Academy: as a learner it reads your courses, notes and messages and helps you plan and learn; as a trainer or administrator it builds courses and runs your work with you. The agent runs with you, on your device or in your own account with its provider, and acts with exactly your rights.",
    address: "Address of the Academy for your agent (MCP server)",
    howClaude:
      "Claude (claude.ai or the desktop app): Customize → Connectors → Add → Add custom connector, paste the address.",
    howChatGpt: "ChatGPT: Settings → Connectors (developer mode) → Create, paste the address, sign-in “OAuth”.",
    howClaudeCode: "Claude Code on your computer: run the command below.",
    howCodex:
      "Codex (CLI, IDE extension or app): run the first command, then the second one, which opens the Academy in your browser to sign in.",
    howConsent: "Your agent opens the Academy: sign in and click “Allow”. That's all, no key to copy.",
    connected: "Connected agents",
    howTitle: "How to connect an agent",
    howMeta: "Claude, ChatGPT, Claude Code, Codex",
    none: "No agent connected yet.",
    since: "connected on {date}",
    disconnect: "Disconnect",
    disconnectConfirm: "Disconnect “{name}”? It loses access straight away.",
    skills: {
      title: "Skills for your assistant",
      intro:
        "Skills teach Claude or Codex how to work in the Academy for your roles: which steps to take, what to ask you first, what costs money. Download the package for your assistant and install it once; it holds the Academy's address, never a password or key.",
      yours: "Your skills",
      names: {
        basics: "Basics",
        learner: "Learning",
        trainer: "Teaching",
        mentor: "Mentoring",
        admin: "Administration",
        hr: "People development",
        finance: "Finances",
      },
      about: {
        basics: "how to work in the Academy safely, for everyone",
        learner: "courses, plan, practice, labs, certificates and messages",
        trainer:
          "build courses from your material, classes, live sessions, grading; build and follow the course factory's topic kits, decide on them and start jobs",
        mentor: "mentoring plans, slots, packages and shared material",
        admin: "people, roles, teams, sign-in, integrations, knowledge and security",
        hr: "required trainings, records, employment, skills and automation",
        finance: "plan, add-ons, sales, vouchers and payouts",
      },
      download: { claude: "Download for Claude", codex: "Download for Codex" },
      version: "Version {version}",
      updated:
        "Your skills changed since your last download (new roles or a newer Academy). Download them again and replace the old ones.",
      howTitle: "How to install",
      howMeta: "Claude, Claude Code, Codex",
      claudeTitle: "Claude",
      claudeUpload:
        "Claude (claude.ai or the desktop app): Customize → Plugins → Add → Upload plugin, and choose the downloaded file academy-claude.zip as it is.",
      claudeConnect:
        "Open the plugin's tab “Connectors” and connect “academy”. Sign in to the Academy and click “Allow”.",
      claudeCode:
        "Claude Code: unpack the file into the folder .claude/skills in your home folder, so that .claude/skills/academy exists.",
      claudeCodeSignIn: "Start Claude Code, type /mcp, choose “academy” and sign in to the Academy in your browser.",
      codexTitle: "Codex",
      codexCopy:
        "Unpack academy-codex.zip and copy the folders in plugins/academy/skills into the folder .agents/skills in your home folder.",
      codexServer: "Add the Academy and sign in: run these two commands.",
      codexApp:
        "Codex app instead: codex plugin marketplace add with the unpacked folder, restart the app and install the plugin “academy” under Plugins.",
      noCredential:
        "Your assistant signs in with your own account and can do only what you can do. Disconnect it under “Connected agents” at any time.",
    },
    appCallback: {
      body: "Your sign-in is done. The learning app takes over from here.",
      notInstalled:
        "If nothing happens, open the learning app on this device and sign in there again. This page keeps nothing of your sign-in.",
    },
    appPair: {
      title: "Open this with the learning app",
      body: "This link connects the app Learning Companion with an account. Scan the QR code with the app, or open the link on the device where the app is installed.",
      notInstalled: "No app on this device? Install Learning Companion first. This page keeps nothing of the code.",
    },
    scopeAll: "Allowed: everything you may do",
    scopeSome: "Allowed: {list}",
    scopeShort: {
      learnRead: "reading your learning",
      learnWrite: "learning for you",
      messages: "your messages",
      purchase: "purchases",
      voice: "speaking and listening",
    },
    scope: {
      learnRead:
        "read your learning: courses, lessons, progress, notes, classes, appointments, Creative Space and groups",
      learnWrite:
        "learn for you: e.g. save progress and notes, answer quizzes, register for sessions, work in Creative Space",
      messages: "read and write your messages, also with the platform team",
      purchase:
        "start purchases, which you pay on the payment provider's page, and manage your subscriptions and vouchers",
      voice:
        "speak and listen: dictation, read-aloud and voice conversations; your voice goes through our servers to the speech provider",
    },
    privacy:
      "What your agent reads in the Academy goes to its provider (e.g. Anthropic or OpenAI) under your agreement with them. Agents without a sign-in can use an access key below instead.",
    consent: {
      title: "Connect “{name}” to your Academy?",
      titleUnknown: "Connect an AI agent?",
      as: "You're signed in as {name} ({email}).",
      canTitle: "The agent can",
      canRead: "read your courses, progress, notes, classes, groups and messages",
      canAct: "act for you: e.g. take notes, write messages, book a mentoring appointment",
      sameRights: "never more than you may do yourself",
      nothing: "Nothing this agent asked for can be allowed. Start the connection again in your AI agent.",
      official: "This is the Academy's own learning app. It gets only what you allow here, like any other app.",
      sendsTo: "The answer goes to: {hosts}",
      warning:
        "Only allow this if you've just added the Academy to your AI agent yourself. You can disconnect it any time under My account → My AI agents.",
      allow: "Allow",
      deny: "Deny",
      broken: "This link is incomplete. Start the connection again in your AI agent.",
    },
  },
  agenda: {
    title: "Coming up",
    nothing: "Nothing coming up. New live sessions, mentoring appointments and messages show up here.",
    live: "Live",
    liveNow: "Live now",
    mentoring: "Mentoring",
    nextWith: "Next appointment with {name}: {date}",
    with: "With {name}",
    tasks: "{count, plural, one {# open task} other {# open tasks}}",
    unread: "{count, plural, one {# unread message} other {# unread messages}}",
  },
  aiAccess: {
    title: "AI for learners",
    intro:
      "Students and mentees bring no AI of their own into the Academy. Here you decide whether they may use AI: the AI learning companion (chat) and practice questions, both on your organisation's AI providers. Both count towards your daily AI budget. Trainers, mentors and admins always may. The live tutor is turned on per course. Your learners can still connect their own AI agent from outside (My account → My AI agents).",
    toggle: "Offer the AI learning companion to students and mentees",
    on: "On: they see “AI learning companion” in the menu, in lessons and on course pages.",
    off: "Off: they don't see the AI learning companion anywhere.",
    notOffered:
      "Your organisation doesn't offer the AI learning companion. You can connect your own AI agent under My account → My AI agents.",
    knowledgeToggle: "Let students and mentees ask about the company's knowledge",
    knowledgeOn: "On: the AI learning companion also answers from the documents each of them may read.",
    knowledgeOff: "Off: only trainers, mentors and admins can ask about the company's knowledge.",
  },
};

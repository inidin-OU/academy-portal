/** Age groups, statuses and organisation kinds (ADR 0216). */
export default {
  groups: {
    under_6: "Under 6",
    "6_9": "6–9",
    "10_13": "10–13",
    "14_15": "14–15",
    "16_17": "16–17",
    "18_plus": "18 and over",
  },
  engagement: {
    employee: "Employee",
    apprentice: "Apprentice",
    dual_student: "Dual student",
    working_student: "Working student / student assistant",
    intern: "Intern",
    pupil_internship: "School work experience",
    trainee: "Trainee",
    temporary: "Temporary / mini job",
    external: "External (freelance, agency, contractor)",
    manager: "Manager",
    other: "Other",
  },
  kinds: {
    business: "Company",
    university: "University",
    nonprofit: "Non-profit organisation",
    school: "School",
    kindergarten: "Kindergarten",
  },
  kindLabel: "Kind of organisation",
  kindHint:
    "Company organisations train their employees and apprentices or offer training. Schools, universities and other kinds will follow.",
  adult: "I am at least 18 years old.",
  ownerAdult: "I am at least 18 years old.",
  fields: {
    age: "Age group",
    ageHint: "Only the group is kept, never a date of birth.",
    engagement: "Status",
    choose: "Please choose",
  },
  gate: {
    title: "A quick question first",
    intro:
      "Your age group and your status in the organisation decide which AI features are open to you and how they work. The AI features stay closed until then; everything else works as usual.",
    introPlatform:
      "The platform is open to adults at the moment. Please confirm your age to start courses and use the AI features.",
    preset: "Your organisation set your status.",
    why: "People under 18 have extra protection.",
    save: "Save",
    saving: "Saving…",
  },
  profile: {
    managed: "Your organisation manages this; ask it if something is wrong.",
    self: "You confirmed this yourself.",
    conflict:
      "What you said differs from what your organisation set; the younger age group counts until it is settled.",
  },
  people: {
    age: "Age and status",
    unknown: "Age unknown",
    conflict: "differs",
    conflictHint: "The person said a different age group. The younger one counts until you settle it.",
    save: "Save age and status",
    external: "Free learners set their age themselves.",
  },
  import: {
    ageGroup: "The age group isn't one this organisation can have (14_15, 16_17, 18_plus).",
    status: "The status isn't known (for example Employee, Apprentice, Working student).",
    minor: "under 18",
    columns: "Optional columns: age group (14_15, 16_17, 18_plus) and status (employee, apprentice, …).",
  },
  rules: {
    status: "Status",
  },
  minors: {
    title: "Minors in training",
    hint: "People under 18 (apprentices, dual students, work experience) can use the AI features made for them, with extra protection: each sentence is checked before it is shown or read aloud, no speech-to-speech, no recordings unless they choose, conversations go after 90 days, and the companion notes only what they learn. Other AI tools stay closed to them.",
    count: "People under 18 here now: {count}",
    off: "Switched off: people under 18 have the courses, but no AI features.",
    lawful: "We employ these people lawfully and observe the youth employment law of our country.",
    provider: "Our AI providers allow use by people under 18.",
    contact: "Contact person for minors",
    contactHint:
      "For example the training manager or HR, with an email address. The companion names them when a young person needs help outside learning.",
    switchOn: "Open the AI features to minors",
    switchOff: "Close them again",
    on: "Open to minors since {when}.",
    rules: "Their protections apply in every AI feature they can use.",
    assessmentTitle: "Placement and learning evidence for minors",
    assessmentHint:
      "Off by default. Switch it on only once your organisation has checked it itself (EU AI Act, data protection) and can carry the responsibility.",
    assessmentCheck:
      "Our organisation has checked placement and learning evidence for people under 18 and takes responsibility for it.",
    assessmentSwitchOn: "Switch on",
    assessmentOff: "Switch off",
    assessmentOn: "On since {when}.",
    assessmentLocked: "The platform doesn't allow this at the moment.",
  },
};

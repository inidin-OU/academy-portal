import { CONSENT_TEXTS } from "@academy/contracts";

/**
 * My account → Data: the rights of the person (ADR 0293). Restriction (Art. 18 GDPR), objection to
 * profiling (Art. 21), consents with their words (Art. 7) and who received the data (Art. 19).
 * The consents' own texts come from the contracts, where their versions are kept: change them there.
 */
export default {
  texts: {
    keep_recordings: CONSENT_TEXTS.keep_recordings.text,
    photo_public: CONSENT_TEXTS.photo_public.text,
    trainer_listing: CONSENT_TEXTS.trainer_listing.text,
    organisation_offers: CONSENT_TEXTS.organisation_offers.text,
    course_recommendations: CONSENT_TEXTS.course_recommendations.text,
  },
  kinds: {
    keep_recordings: "Keeping my speaking recordings",
    photo_public: "My photo on public pages",
    trainer_listing: "Me on the public course page",
    organisation_offers: "Offers by email",
    course_recommendations: "News from my learning companion by email",
  },
  title: "Your consents",
  hint: "What you agreed to, in the words you agreed to. You can withdraw each consent here at any time, as easily as you gave it.",
  given: "Given on {date}",
  notGiven: "Not given",
  give: "Agree",
  withdraw: "Withdraw",
  withdrawConfirm: "Withdraw this consent? What it allowed stops at once.",
  suspended:
    "Switched off on {date}: you chose this before consents were recorded with their words, and the words you agreed to are not on record. If you want it, agree to the text above.",
  confirmCurrent: "Confirm with this text",
  newVersion: "The text changed since you agreed. Read it and agree again, or withdraw.",
  none: "There is nothing to agree to here yet.",
  foldMeta: "{given} given · {open} not given",
  history: "History of your consents",
  historyLine: "{kind}, {organisation}: given on {given} ({via}), text version {version}",
  historyWithdrawn: "withdrawn on {date}",
  historyUnproven: "switched off on {date}, as its words were not on record",
  historyUnsubscribed: "unsubscribed by the link in an email on {date}",
  via: {
    account: "in your account",
    booking: "at a booking",
    learning: "under My learning",
    migration: "carried over",
  },
  restriction: {
    title: "Restrict the processing of your data",
    hint: "Under Art. 18 GDPR you can have the processing of your data restricted, for example while its accuracy is checked. Choose what it covers. For those purposes your data is kept, but not used beyond that, with no exception unless your organisation (or, for a platform account, we) records one for a reason the law allows.",
    change: "Change what it covers",
    notCovered:
      "Your sign-in, your own access to your data and its download, deleting your account, and your contracts, payments and invoices are not covered here. To restrict those, send a data request below.",
    purposesLabel: "What the restriction covers",
    purposes: {
      ai: {
        title: "AI processing",
        hint: "No AI works with what you write, say or hand in, or with what is known about you: the learning companion, practice, placement tests, feedback on your language, dictation and reading aloud.",
      },
      evaluation: {
        title: "Evaluation and profiling of your learning",
        hint: "No estimate of how well you master skills, no adaptive path, no course analytics, estimates or forecasts about you for teachers, no recommendations, no record of which videos you watch, no Pro report.",
      },
      reminders: {
        title: "Reminders and notifications from your learning data",
        hint: "No reminders of required trainings (and none to your managers about them), no reminders or news from the companion, no emails of automation rules about you.",
      },
      coursework: {
        title: "Your course work",
        hint: "Your progress, quiz answers, hand-ins and their grading, lab and Creative Space submissions are not processed, and no speaking recordings are kept. You can't hand in work while this is restricted.",
      },
      communications: {
        title: "Your messages",
        hint: "You send no messages or questions to teachers, and no emails tell you of new messages. Messages others send you are kept.",
      },
    },
    ground: "Why do you restrict the processing?",
    grounds: {
      accuracy: "My data is wrong, and I want it restricted until it is checked",
      unlawful: "The processing is unlawful, and I want it restricted instead of my data being erased",
      legal_claims: "I need the data kept for a legal claim",
      objection: "I objected to the processing, and the decision is still open",
    },
    bases: {
      consent: "with your consent",
      legal_claims: "for legal claims",
      protection_of_others: "to protect another person's rights",
      public_interest: "for an important public interest",
    },
    restrict: "Restrict processing",
    confirm:
      "Restrict the processing of your data for what you chose? It stops at once, provisionally, and your organisations are told to review it.",
    since: "Provisionally restricted since {date}. Reason: {ground}",
    reviewOrganisation: "Your organisation reviews the request: {organisations}.",
    reviewPlatform: "We review the request.",
    exceptions: "Exceptions",
    exceptionLine: "{who} made an exception for {purpose} ({basis}) on {date}. Reason:",
    liftAnnounced:
      "{who} will lift the restriction on {date}, where it processes your data. If you disagree, tell them before then. Their reason:",
    liftedBy:
      "{who} lifted the restriction on {date}, where it processes your data. You can ask again here. Their reason:",
    save: "Save what it covers",
    lift: "Lift the restriction",
    liftConfirm: "Lift the restriction? Your data is processed as before, and your organisations are told.",
    told: "When you restrict processing, change it or lift it, your organisations are told. Nothing ends by time alone: only you lift it, or the reviewer after telling you first.",
  },
  profiling: {
    title: "Object to profiling",
    hint: "You can object to being profiled. For your own learning on the platform the Academy offers this voluntarily; where your organisation evaluates your learning on the basis of its legitimate interests, it is your right under Art. 21 GDPR. The Academy then keeps no estimate of how well you master skills, shows you each course in its own order instead of an adaptive path, leaves you out of the course analytics your teachers see, and makes no recommendations or reminders from what you do. Nothing else changes for you.",
    object: "Object to profiling",
    since: "You objected on {date}.",
    resume: "Withdraw my objection",
  },
  recipients: {
    title: "Who received your data",
    hint: "When your data is corrected, erased or restricted, these recipients are told (Art. 19 GDPR), as far as the Academy can do it.",
    foldCount: "{count, plural, =0 {No recipients} one {# recipient} other {# recipients}}",
    foldNotices: "{count, plural, =0 {no notice sent} one {# notice sent} other {# notices sent}}",
    kinds: {
      organisation: "{organisation}",
      automation: "Automations of {organisation}",
      hr_system: "HR system of {organisation}",
      chat: "{name} of {organisation}",
      calendar: "Your calendar subscription with {organisation}",
      ai_service: "AI service: {name}",
    },
    organisation: {
      member: "You are a member.",
      learner: "You learn there.",
    },
    ai: {
      platform: "For the platform's AI.",
      organisation: "For your organisation's AI.",
    },
    automations: "{count, plural, one {# automation} other {# automations}} receive events about people.",
    notified: {
      notice: "Told by a notice to its administrators",
      event: "Told automatically",
      not_automatic: "Not told automatically",
    },
    notAutomaticHint:
      "The Academy can't tell your organisation's own systems or your calendar itself: the notice to your organisation asks it to. The AI services keep nothing beyond answering, by their terms.",
    none: "No one yet.",
    notices: "Notices sent",
    changes: {
      rectified: "Correction",
      erased: "Erasure",
      restricted: "Restriction",
      restriction_lifted: "Restriction lifted",
    },
    noticeLine: "{change}: {organisation}, {date}",
    platform: "the platform's team",
  },
};

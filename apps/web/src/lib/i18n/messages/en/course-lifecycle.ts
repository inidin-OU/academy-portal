// A course's way out (ADR 0566): deactivate, archive, delete.
export default {
  part: "Status",
  notYours: "Only the course's author or an administrator of the organisation may deactivate, archive or delete it.",
  admin: {
    intro:
      "Every course of the organisation: deactivate (pause), archive or delete it. Trainers do this for their own courses in the course studio.",
    empty: "No courses yet.",
  },
  meta: {
    published: "Active",
    draft: "Draft",
    deactivated: "Deactivated",
    archived: "Archived",
  },
  state: {
    active: "The course is active: in the catalogue as you set it, open to new learners.",
    draft: "The course is a draft: only trainers see it.",
    deactivated:
      "Deactivated since {date}: out of the catalogue and offers, nobody new can be assigned or enrol. People already in it keep learning.",
    archived: "Archived: learners can no longer open it. Certificates, records and notes stay.",
    moderation: "Archived by a moderation decision: it can't be restored.",
  },
  deactivate: {
    title: "Deactivate (pause)",
    text: "The course leaves the catalogue and offers; nobody new can be assigned, enrol or buy it. People already in it keep learning. You can reactivate it with one click.",
    button: "Deactivate",
    confirm: "Deactivate “{title}”? People already in it keep learning; nobody new gets in until you reactivate it.",
    onlyPublished: "Only a published course can be deactivated.",
  },
  reactivate: {
    title: "Reactivate",
    text: "The course is paused. Reactivated, it is open to new learners again and back in the catalogue if it is listed there.",
    button: "Reactivate",
  },
  archive: {
    title: "Archive",
    text: "Moves the course out of the main list into the tab “Archive”. Learners can no longer open it; certificates, records and notes stay. You can restore it there.",
    button: "Archive",
    confirmTitle: "Archive “{title}”?",
    confirmIntro: "The course goes to the archive. You can restore it from there at any time.",
    learners:
      "{count, plural, =0 {Nobody is learning in it.} one {# person learned in it: they can no longer open it.} other {# people learned in it: they can no longer open it.}}",
  },
  unarchive: {
    title: "Restore from the archive",
    text: "Brings the course back as it was before: published or draft, and still deactivated if it was.",
    button: "Restore",
  },
  delete: {
    title: "Delete",
    text: "Moves the course to the trash: it disappears for everyone at once. You can restore it from the trash for 30 days (administrators for 60); then it is deleted for good with everything it holds.",
    button: "Delete course",
    confirmTitle: "Delete “{title}”?",
    confirmIntro:
      "The course goes to the trash now. When it is deleted for good, what is listed on the left goes; what is listed on the right stays.",
  },
  blocked: "This isn't possible yet. End this first:",
  blockers: {
    training: "A mandatory training requires it (teams)",
    program: "A programme holds it",
    linked: "Other courses show it as a deep dive or choice",
    offer: "A marketplace offer sells it",
    live: "Live sessions belong to it",
    pending_order: "A purchase of it is not paid yet",
  },
  goes: {
    title: "What disappears",
    lessons: "{count, plural, one {# lesson} other {# lessons}} with sections, deep dives and versions",
    files: "{count, plural, one {# file or picture} other {# files and pictures}}, the audio version",
    learners: "Progress, answers and notes of {count, plural, one {# person} other {# people}}",
    classes: "Assignments to {count, plural, one {# class} other {# classes}}, all enrolments",
    versions: "{count, plural, one {# published version} other {# published versions}}",
  },
  stays: {
    title: "What stays",
    trainingRecords:
      "{count, plural, one {# round} other {# rounds}} of mandatory training with their certificates (with the course title)",
    badges: "{count, plural, one {# badge} other {# badges}} learners earned",
    orders: "{count, plural, one {# purchase} other {# purchases}} with invoices (for accounting)",
  },
  archiveTab: {
    label: "Archive",
    intro: "Archived courses: learners can't open them. Restore one, or delete it.",
    empty: "No archived courses.",
    wasPublished: "Published on {date}",
    wasDraft: "Draft",
    moderation: "Removed by a moderation decision",
  },
};

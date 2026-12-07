export default {
  title: "Data retention",
  intro:
    "Set your organisation's retention periods. Nothing expires automatically until you confirm a preview and enable cleanup.",
  rules: "Retention rules",
  active: "Automatic cleanup enabled",
  paused: "Automatic cleanup paused",
  schedule:
    "Runs daily after 03:00 in the platform’s time zone. Each run handles up to 200 entries per data source; remaining entries follow in later runs. Empty fields mean keep without a time limit.",
  keep: "No expiry",
  enable: "Enable automatic cleanup",
  preview: "Preview",
  pause: "Pause now",
  previewExpires: "Preview valid until {date}.",
  category: "Category",
  eligible: "Eligible",
  protected: "Protected",
  hold: "Hold",
  held: "On hold",
  protectionHint:
    "Active or still required evidence, referenced recordings and pending proof reviews are protected. Counts are current estimates; dependencies and holds are checked again during cleanup.",
  confirm: "I have reviewed the counts and chosen periods and authorise irreversible cleanup under these rules.",
  save: "Confirm and save",
  saved: "Saved.",
  holds: "Cleanup holds",
  holdHint:
    "Holds protect an entire category or all categories from automated cleanup and its file queue. They do not replace separate controls for account erasure, organisation deletion or key destruction.",
  all: "All categories",
  reason: "Administrative reason or reference",
  addHold: "Create hold",
  noHolds: "No legal hold so far.",
  released: "Released on {date}",
  releaseWarning: "After release, active retention rules may delete the affected expired data.",
  confirmRelease: "Release hold",
  cancel: "Cancel",
  release: "Review release",
  runs: "Cleanup history",
  pendingFiles: "{count, plural, one {# file deletion is pending} other {# file deletions are pending}}",
  runConfirm: "Run one batch now using the already confirmed rules. Eligible data will be removed irreversibly.",
  run: "Run cleanup now",
  done: "Cleanup completed.",
  noRuns: "No cleanup runs yet.",
  date: "Date",
  liveRecordings: "Live session recordings",
  liveRecordingsHint:
    "How long a live session's recording is kept after the session. Participants see this before they agree to be recorded; then the recording is deleted every day after 03:00 in the platform’s time zone, also while the rules above are off (a hold keeps it). Sessions already planned keep their period. Recordings made before periods existed have none until their host sets one.",
  liveRecordingsDays: "Days after the session",
  liveRecordingsSave: "Save period",
  categories: {
    records: "Closed training rounds",
    attemptContents: "Quiz answer contents",
    recordings: "Unused live recordings",
    chat: "Live chats",
    externalEvidence: "Expired external proofs",
    usageLogs: "Usage and learning logs",
  },
  hints: {
    records:
      "Days after closure. Open rounds, currently valid dated evidence and the latest completion of an active requirement stay.",
    attemptContents:
      "Days after the attempt. Answers and finished/expired question snapshots are cleared; scores and attempt counts stay.",
    recordings:
      "Days after the recording and session end. Current course usage and historical course versions protect the recording.",
    chat: "Days after ended live chats. Conversations with the AI learning companion belong to the person alone and are outside this rule, as are direct inbox messages.",
    externalEvidence:
      "Days after creation. Only rejected, failed or expired proofs without a linked training round are removed.",
    usageLogs:
      "AI usage, xAPI logs and the detailed logs of finished cmi5, Tin Can and H5P registrations (their completion stays; open ones are kept); at least 32 days to preserve the current budget period. The immutable security audit trail stays.",
  },
};

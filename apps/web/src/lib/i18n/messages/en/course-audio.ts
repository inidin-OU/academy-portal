/** Listening to a course (ADR 0438): its audio versions, the player and the trainers' switch. */
export default {
  title: "Listen",
  meta: "{count} episodes, also without a screen",
  aiVoices: "AI voices",
  style: "Version",
  styles: {
    narrated: "Audio version",
    dialog: "Conversation of two voices",
    read: "Read aloud",
  },
  readInstead:
    "This lesson is read as it stands: its script for listening didn't pass the check that it says only what the lesson says.",
  questions: "Review: yes or no?",
  yes: "Yes",
  no: "No",
  right: "Right.",
  notQuite: "Not quite: listen again.",
  transcript: "Transcript",
  heard: "heard",
  hint: "Playback goes on with the screen locked; headphones and the lock screen start, pause and skip. In the learning app it also plays offline. Heard to the end, a lesson counts as done.",
  download: "Download all episodes (ZIP)",
  switchTitle: "Audio version for learners",
  switchHint: "Made with your organisation's AI, for everyone in the course",
  make: "Make it",
  status: {
    ordered: "being made",
    ready: "ready",
    failed: "failed",
  },
};

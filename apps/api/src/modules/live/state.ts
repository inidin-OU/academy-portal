import type { LiveSessionState } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import type { Claims } from "../../auth/plugin.js";
import { isModerator, visible } from "./access.js";
import type { LiveContext } from "./context.js";
import { sessionFiles } from "./files.js";
import * as repo from "./repo.js";

/** The full room state for someone who joined: people, polls, Q&A, chat, files, media and their recording consent. */
export async function liveState(
  c: LiveContext,
  tx: Tx,
  s: repo.SessionRecord,
  user: Claims,
): Promise<LiveSessionState> {
  const people = await repo.participants(tx, s.id);
  const me = people.find((p) => p.userId === user.sub)!;
  const moderator = isModerator(s, user) || me.role === "presenter";
  const [deepl] = await tx`select 1 from integration_settings where provider = 'deepl'`;
  return {
    // The organisation's own speech recognition, or the platform's.
    captionsAvailable: (await c.speech.forTenant(user.tid, "transcription.live")) !== null,
    translationAvailable: Boolean(deepl),
    session: repo.toSession(s),
    me,
    participants: people,
    polls: await repo.polls(tx, s.id, user.sub, moderator),
    questions: await repo.questions(tx, s.id, user.sub, undefined, moderator),
    chat: await repo.chat(tx, s.id),
    files: await sessionFiles(tx, c.config, s.id, user.tid),
    media: c.media(user.sub, s),
    recordingConsent: await repo.myRecordingConsent(tx, s, user.sub, me.role),
  };
}

/** Read-only view (no join): the summary page for ended sessions and the lobby before joining. */
export async function sessionView(tx: Tx, user: Claims, id: string) {
  const s = await visible(tx, user, id);
  const participants = await repo.participants(tx, id);
  const moderator = isModerator(s, user);
  let questions = await repo.questions(tx, id, user.sub, undefined, moderator);
  let chat = await repo.chat(tx, id);
  // With a recording, what comes with it afterwards names only the people it recorded: questions
  // and chat of the others carry no name (ADR 0309). Those leading the session and the author see it.
  if (s.status === "ended" && s.recordingRanAt && !moderator) {
    const named = new Set([...(await repo.recordableIds(tx, s)), user.sub]);
    const authors = new Map(
      (
        await tx<{ id: string; authorId: string }[]>`select id, author_id from live_questions where session_id = ${id}`
      ).map((q) => [q.id, q.authorId]),
    );
    questions = questions.map((q) => (named.has(authors.get(q.id) ?? "") ? q : { ...q, authorName: "" }));
    chat = chat.map((m) => (named.has(m.userId) ? m : { ...m, userId: "", name: "" }));
  }
  return {
    session: repo.toSession(s),
    participants,
    polls: await repo.polls(tx, id, user.sub, moderator),
    questions,
    chat,
    recordingConsent: await repo.myRecordingConsent(
      tx,
      s,
      user.sub,
      participants.find((p) => p.userId === user.sub)?.role ?? null,
    ),
  };
}

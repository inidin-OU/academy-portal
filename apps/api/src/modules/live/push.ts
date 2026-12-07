import { topics, type ModerationAction, type Presenting, type SessionEvent } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import type { Claims } from "../../auth/plugin.js";
import { deliver } from "../../inbox/inbox.js";
import type { LiveContext } from "./context.js";
import { sessionFiles } from "./files.js";
import * as repo from "./repo.js";

/** Sends an event to everyone in the session; a failure is logged, never thrown. */
export const broadcast = (c: LiveContext, tenantId: string, sessionId: string, event: SessionEvent) =>
  c.hub
    .publish(topics.session(tenantId, sessionId), event)
    .catch((err) => c.log.error({ err }, "session broadcast failed"));

/** After an answer went to the participants' inbox: notify them (realtime and email). */
export const delivered = (c: LiveContext, tenantId: string, conversationId: string | null, authorId: string) => {
  if (conversationId) {
    const { sql, hub, keyring, mailer, config, log } = c;
    void deliver({ sql, hub, keyring, mailer, config, log }, tenantId, conversationId, authorId).catch((err) =>
      log.error({ err }, "live answer delivery failed"),
    );
  }
};

/** The session's files, to everyone in it. */
export const pushFiles = async (c: LiveContext, tenantId: string, sessionId: string) => {
  const files = await withTenant(c.sql, { tenantId, system: true }, (tx) =>
    sessionFiles(tx, c.config, sessionId, tenantId),
  );
  await broadcast(c, tenantId, sessionId, { kind: "files", files });
};

/** The session's participants, to everyone in it. */
export const pushParticipants = async (c: LiveContext, tenantId: string, sessionId: string) => {
  const people = await withTenant(c.sql, { tenantId, system: true }, (tx) => repo.participants(tx, sessionId));
  await broadcast(c, tenantId, sessionId, { kind: "participants", participants: people });
};

/** The session as it is now, to everyone in it. */
export const pushStatus = async (c: LiveContext, tenantId: string, sessionId: string) => {
  const s = await withTenant(c.sql, { tenantId, system: true }, (tx) => repo.getSession(tx, sessionId));
  if (s) await broadcast(c, tenantId, sessionId, { kind: "status", session: repo.toSession(s) });
};

/** What the stage shows now, to everyone in the session. */
export const pushStage = (c: LiveContext, tenantId: string, sessionId: string, presenting: Presenting | null) =>
  broadcast(c, tenantId, sessionId, { kind: "stage", presenting });

/** What a moderator did to someone, to everyone in the session. */
export const tellEveryone = (
  c: LiveContext,
  tenantId: string,
  sessionId: string,
  userId: string,
  action: ModerationAction,
) => broadcast(c, tenantId, sessionId, { kind: "moderation", userId, action });

/** A poll as everyone sees it (without the viewer's own vote). */
export const pushPoll = async (c: LiveContext, tenantId: string, sessionId: string, pollId: string, viewer: Claims) => {
  const [poll] = await withTenant(c.sql, { tenantId, system: true }, (tx) =>
    repo.polls(tx, sessionId, viewer.sub, false, pollId),
  );
  if (!poll) return;
  const { myVote: _mine, ...shared } = poll;
  await broadcast(c, tenantId, sessionId, { kind: "poll", poll: shared });
};

/** A question as everyone sees it (without the viewer's own vote). */
export const pushQuestion = async (
  c: LiveContext,
  tenantId: string,
  sessionId: string,
  questionId: string,
  viewer: Claims,
) => {
  const [q] = await withTenant(c.sql, { tenantId, system: true }, (tx) =>
    repo.questions(tx, sessionId, viewer.sub, questionId),
  );
  if (!q) return;
  const { votedByMe: _mine, ...shared } = q;
  await broadcast(c, tenantId, sessionId, { kind: "question", question: shared });
};

/** Dismissed questions disappear for everyone. */
export const pushDismissedQuestion = (c: LiveContext, tenantId: string, sessionId: string, questionId: string) => {
  const event: SessionEvent = {
    kind: "question",
    question: {
      id: questionId,
      text: "",
      authorName: "",
      votes: 0,
      status: "dismissed",
      answer: null,
      aiDraft: null,
      createdAt: new Date().toISOString(),
    },
  };
  return broadcast(c, tenantId, sessionId, event);
};

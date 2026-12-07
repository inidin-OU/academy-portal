/**
 * The person's own spaces in their data export: the AI mentor, private messages and mentoring. An
 * administrator's export gets a stand-in for what only the person may export (ADR 0138, 0276).
 */
import { companionExport } from "./companion-export.js";
import { OWN_ONLY, q, type ExportContext } from "./export-common.js";

/** The `mentor` and `inbox` parts of the export. */
export async function conversationsOf({ tx, tenantId, userId, keyring, companion, own }: ExportContext) {
  return {
    mentor: {
      ...(companion
        ? await companionExport(tx, companion, tenantId, userId)
        : {
            conversations: "only the person can export their conversations with the AI companion",
            memory: "only the person can export what the AI companion keeps about them",
          }),
      practiceSets: own
        ? await q(tx`select course_id, focus, created_at, answered_at from practice_sets where user_id = ${userId}`)
        : OWN_ONLY,
    },
    // Private messages are the person's: an administrator's export leaves them out.
    inbox: !own
      ? OWN_ONLY
      : {
          conversations: await Promise.all(
            (
              await tx<{ id: string; kind: string; subject: string; context: unknown; createdAt: Date }[]>`
          select c.id, c.kind, c.subject, c.context, c.created_at
          from conversations c join conversation_members m on m.conversation_id = c.id where m.user_id = ${userId}
        `
            ).map(async (c) => ({
              ...c,
              subject: await keyring.decryptOr(
                tx,
                tenantId,
                "conversations.subject",
                c.subject,
                "[encrypted; key unavailable]",
              ),
            })),
          ),
          // What they wrote; what others wrote to them belongs to those people.
          messagesWritten: await Promise.all(
            (
              await tx<{ conversationId: string; body: string; createdAt: Date }[]>`
          select conversation_id, body, created_at from messages where author_id = ${userId} order by created_at
        `
            ).map(async (m) => ({
              ...m,
              body: await keyring.decryptOr(tx, tenantId, "messages.body", m.body, "[encrypted; key unavailable]"),
            })),
          ),
        },
  };
}

/** Mentoring bookings with their notes, in either role. */
async function bookingsOf({ tx, tenantId, userId, keyring, own }: ExportContext) {
  return Promise.all(
    (
      await tx<{ topic: string; status: string; startsAt: Date; notes: unknown; asMentor: boolean }[]>`
          select b.topic, b.status, lower(s.during) as starts_at, b.notes, (b.mentor_id = ${userId}) as as_mentor
          from bookings b join mentor_slots s on s.id = b.slot_id where b.learner_id = ${userId} or b.mentor_id = ${userId}
        `
    ).map(async (b) => ({
      ...b,
      notes:
        b.notes === null
          ? null
          : !own
            ? OWN_ONLY
            : await keyring
                .openJson(tx, tenantId, "bookings.notes", b.notes)
                .catch(() => "[encrypted; key unavailable]"),
    })),
  );
}

/** Mentoring workspaces with their goals, in either role. */
async function workspacesOf({ tx, tenantId, userId, keyring, own }: ExportContext) {
  return Promise.all(
    (
      await tx<
        {
          title: string;
          goal: unknown;
          status: string;
          asMentor: boolean;
          partner: string;
          createdAt: Date;
          archivedAt: Date | null;
        }[]
      >`
          select w.title, w.goal, w.status, (w.mentor_id = ${userId}) as as_mentor, u.name as partner, w.created_at, w.archived_at
          from mentoring_workspaces w join users u on u.id = case when w.mentor_id = ${userId} then w.mentee_id else w.mentor_id end
          where w.mentor_id = ${userId} or w.mentee_id = ${userId}
        `
    ).map(async (w) => ({
      ...w,
      goal:
        w.goal === null
          ? null
          : !own
            ? OWN_ONLY
            : await keyring
                .openJson(tx, tenantId, "mentoring_workspaces.goal", w.goal)
                .catch(() => "[encrypted; key unavailable]"),
    })),
  );
}

/** The `mentoring` part of the export. */
export async function mentoringOf(ctx: ExportContext) {
  const { tx, tenantId, userId, keyring, own } = ctx;
  return {
    profile:
      (await tx`select headline, bio, expertise, active from mentor_profiles where user_id = ${userId}`)[0] ?? null,
    bookings: await bookingsOf(ctx),
    workspaces: await workspacesOf(ctx),
    // What they wrote and shared there (the other person's messages are not theirs to receive); the
    // mentoring space is private, so an administrator's export leaves it out.
    messages: !own
      ? OWN_ONLY
      : await Promise.all(
          (
            await tx<{ body: string; createdAt: Date; deletedAt: Date | null }[]>`
          select body, created_at, deleted_at from mentoring_messages where author_id = ${userId} order by created_at
        `
          ).map(async (m) => ({
            ...m,
            body: m.body
              ? await keyring.decryptOr(tx, tenantId, "mentoring_messages.body", m.body, "[encrypted; key unavailable]")
              : "",
          })),
        ),
    files: own
      ? await q(
          tx`select name, size_bytes, created_at from mentoring_files where uploaded_by = ${userId} order by created_at`,
        )
      : OWN_ONLY,
  };
}

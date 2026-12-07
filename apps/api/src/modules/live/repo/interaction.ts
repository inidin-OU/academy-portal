/** What the audience adds during a live session: polls with their votes, questions and the chat. */
import type { ChatMessage, Poll, PollOption, Question } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";

interface PollRow {
  id: string;
  question: string;
  options: { id: string; text: string }[];
  correctOptionId: string | null;
  status: "open" | "closed";
  counts: Record<string, number> | null;
  myVote: string | null;
}

/** Polls with vote counts. The correct answer is hidden while a poll is open, except from moderators. */
export async function polls(
  tx: Tx,
  sessionId: string,
  userId: string,
  moderator: boolean,
  pollId?: string,
): Promise<Poll[]> {
  const rows = await tx<PollRow[]>`
    select p.id, p.question, p.options, p.correct_option_id, p.status,
           (select jsonb_object_agg(option_id, n) from (
              select option_id, count(*)::int as n from live_poll_votes v where v.poll_id = p.id group by option_id
            ) c) as counts,
           (select option_id from live_poll_votes v where v.poll_id = p.id and v.user_id = ${userId}) as my_vote
    from live_polls p
    where p.session_id = ${sessionId} ${pollId ? tx`and p.id = ${pollId}` : tx``}
    order by p.created_at
  `;
  return rows.map((p) => {
    const options: PollOption[] = p.options.map((o) => ({ id: o.id, text: o.text, votes: p.counts?.[o.id] ?? 0 }));
    return {
      id: p.id,
      question: p.question,
      options,
      status: p.status,
      correctOptionId: p.status === "closed" || moderator ? p.correctOptionId : null,
      myVote: p.myVote,
      totalVotes: options.reduce((n, o) => n + o.votes, 0),
    };
  });
}

/**
 * Questions ordered for display: open first, then by upvotes, then oldest first.
 * Pending AI drafts are included only for moderators.
 */
export async function questions(
  tx: Tx,
  sessionId: string,
  userId: string,
  questionId?: string,
  moderator = false,
): Promise<Question[]> {
  const rows = await tx<(Omit<Question, "createdAt"> & { createdAt: Date })[]>`
    select q.id, q.text, u.name as author_name, q.status, q.answer, q.created_at,
           case when ${moderator} and q.ai_draft_status = 'pending' then q.ai_draft end as ai_draft,
           (select count(*)::int from live_question_votes v where v.question_id = q.id) as votes,
           exists (select 1 from live_question_votes v where v.question_id = q.id and v.user_id = ${userId}) as voted_by_me
    from live_questions q join users u on u.id = q.author_id
    where q.session_id = ${sessionId} and q.status <> 'dismissed' ${questionId ? tx`and q.id = ${questionId}` : tx``}
    order by case q.status when 'open' then 0 else 1 end, votes desc, q.created_at
  `;
  return rows.map((q) => ({ ...q, createdAt: q.createdAt.toISOString() }));
}

type FileColumns = { fileId: string | null; fileName: string | null; fileSize: string | null };

/** The latest chat messages (200 unless told otherwise), oldest first, with their attached files. */
export async function chat(tx: Tx, sessionId: string, limit = 200): Promise<ChatMessage[]> {
  const rows = await tx<
    (Omit<ChatMessage, "createdAt" | "file"> & { createdAt: Date; attachedId: string | null } & FileColumns)[]
  >`
    select * from (
      select m.id, m.user_id, u.name, m.text, m.created_at, m.file_id as attached_id, f.id as file_id, f.name as file_name, f.size_bytes as file_size
      from live_chat_messages m join users u on u.id = m.user_id
      left join live_session_files f on f.id = m.file_id
      where m.session_id = ${sessionId}
      order by m.created_at desc limit ${limit}
    ) recent order by created_at
  `;
  // No `file` for a message that never had one; null for one whose file is in the trash (the row
  // policy hides it) — the contract's two cases. A file deleted for good clears file_id.
  return rows.map(({ attachedId, fileId, fileName, fileSize, ...m }) => ({
    ...m,
    createdAt: m.createdAt.toISOString(),
    ...(attachedId ? { file: fileId ? { id: fileId, name: fileName!, sizeBytes: Number(fileSize) } : null } : {}),
  }));
}

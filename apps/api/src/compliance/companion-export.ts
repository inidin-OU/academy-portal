/**
 * The AI companion's part of a person's own data export. It reads with the person's companion key, so it is
 * its own part: the organisation's export never calls it.
 */
import type { Tx } from "../db/client.js";
import type { PersonKeyring } from "../crypto/person-keys.js";
import { languagesExport } from "../modules/language/trainer.js";
import { memoriesOf, settingsOf, summariesOf } from "../companion/memory.js";
import { wishesOf } from "../companion/plan.js";
import { pathOf } from "../companion/courses.js";
import { noticesOf } from "../companion/radar.js";
import { careerOf } from "../companion/career.js";

/**
 * What the AI companion keeps of a person (ADR 0138, 0139): their conversations and its memory, for
 * their own export only, in a transaction acting as them. For a free learner it is their one memory,
 * the platform's (ADR 0352), and `elsewhere` reads the courses of other organisations on their path.
 */
export async function companionExport(
  tx: Tx,
  companion: PersonKeyring,
  tenantId: string,
  userId: string,
  elsewhere?: (ids: string[]) => Promise<Map<string, { title: string; total: number; done: number }>>,
): Promise<{ conversations: unknown[]; memory: Record<string, unknown> }> {
  return {
    conversations: await Promise.all(
      (
        await tx<{ id: string; courseId: string | null; title: string; createdAt: Date }[]>`
        select id, course_id, title, created_at from mentor_conversations where user_id = ${userId}
      `
      ).map(async (c) => ({
        ...c,
        title: await companion.decryptOr(
          tx,
          { tenantId, userId, field: "mentor_conversations.title", purpose: "export" },
          c.title,
          "[encrypted; key unavailable]",
        ),
        messages: await Promise.all(
          (
            await tx<{ role: string; text: string; createdAt: Date }[]>`
            select role, text, created_at from mentor_messages where conversation_id = ${c.id} order by seq
          `
          ).map(async (m) => ({
            ...m,
            // Who wrote it, in words: an answer of the AI is generated text (ADR 0321), spoken ones included (kept as text).
            writtenBy: m.role === "assistant" ? "AI (generated)" : "you",
            text: await companion.decryptOr(
              tx,
              { tenantId, userId, field: "mentor_messages.text", purpose: "export" },
              m.text,
              "[encrypted; key unavailable]",
            ),
          })),
        ),
      })),
    ),
    // What the companion keeps about them (ADR 0139), with their own export only.
    memory: {
      ...(await settingsOf(tx, userId)),
      notes: await memoriesOf(tx, companion, { tenantId, userId }),
      summaries: await summariesOf(tx, companion, { tenantId, userId }),
      wishes: await wishesOf(tx, companion, { tenantId, userId }),
      path: await pathOf(tx, companion, { tenantId, userId }, elsewhere),
      notices: await noticesOf(tx, companion, { tenantId, userId }),
      targetRole: (await careerOf(tx, companion, { tenantId, userId })).target?.name ?? null,
      // The language trainer (ADR 0220).
      languages: await languagesExport(tx, companion, { tenantId, userId }),
    },
  };
}

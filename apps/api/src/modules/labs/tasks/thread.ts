/**
 * The learner's inbox thread about a task: its wording in six languages and posting to it. Its own part
 * because setting a task and grading a submission both write to the same thread.
 */
import { textLocale, type Locale, type TextLocale } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { mailTimeIn } from "../../../time/recipient.js";
import { addMessage, startConversation } from "../../../inbox/inbox.js";
import type { Keyring } from "../../../crypto/keyring.js";

/** What the learner's thread about a task says, in the learner's language (ADR 0107). */
const WORDS: Record<
  TextLocale,
  { subject: string; set: string; due: string; passed: string; failed: string; returned: string; feedback: string }
> = {
  de: {
    subject: "Programmieraufgabe: {title}",
    set: "Neue Programmieraufgabe „{title}“.",
    due: "Fällig: {date}",
    passed: "Ihre Abgabe zu „{title}“ ist bestanden.",
    failed: "Ihre Abgabe zu „{title}“ ist nicht bestanden.",
    returned: "Ihre Abgabe zu „{title}“ ist zur Überarbeitung zurückgegeben.",
    feedback: "Rückmeldung:",
  },
  en: {
    subject: "Coding task: {title}",
    set: "New coding task “{title}”.",
    due: "Due: {date}",
    passed: "Your submission for “{title}” has passed.",
    failed: "Your submission for “{title}” has not passed.",
    returned: "Your submission for “{title}” was returned for changes.",
    feedback: "Feedback:",
  },
  es: {
    subject: "Tarea de programación: {title}",
    set: "Nueva tarea de programación «{title}».",
    due: "Entrega: {date}",
    passed: "Su entrega de «{title}» está aprobada.",
    failed: "Su entrega de «{title}» no está aprobada.",
    returned: "Su entrega de «{title}» se ha devuelto para cambios.",
    feedback: "Comentarios:",
  },
  fr: {
    subject: "Exercice de programmation : {title}",
    set: "Nouvel exercice de programmation « {title} ».",
    due: "À rendre : {date}",
    passed: "Votre rendu pour « {title} » est réussi.",
    failed: "Votre rendu pour « {title} » n'est pas réussi.",
    returned: "Votre rendu pour « {title} » a été renvoyé pour modifications.",
    feedback: "Retour :",
  },
  it: {
    subject: "Compito di programmazione: {title}",
    set: "Nuovo compito di programmazione «{title}».",
    due: "Scadenza: {date}",
    passed: "La Sua consegna per «{title}» è superata.",
    failed: "La Sua consegna per «{title}» non è superata.",
    returned: "La Sua consegna per «{title}» è stata restituita per modifiche.",
    feedback: "Riscontro:",
  },
  et: {
    subject: "Programmeerimisülesanne: {title}",
    set: "Uus programmeerimisülesanne „{title}“.",
    due: "Tähtaeg: {date}",
    passed: "Teie esitatud töö ülesandele „{title}“ on arvestatud.",
    failed: "Teie esitatud töö ülesandele „{title}“ ei ole arvestatud.",
    returned: "Teie esitatud töö ülesandele „{title}“ saadeti parandamiseks tagasi.",
    feedback: "Tagasiside:",
  },
};
/** The thread's wording in the learner's language: German when none is set, English when theirs has none. */
export const wordsOf = (locale: string | null) => WORDS[textLocale((locale ?? "de") as Locale)] ?? WORDS.en;
/** Puts the values into a text's `{name}` places. */
export const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");
/** A task's deadline line for a learner, in their zone with its name (ADR 0535 addendum Z6). */
export const dueLine = (text: string, due: string | null | undefined, locale: string | null, zone: string) =>
  due ? [fill(text, { date: mailTimeIn(new Date(due), locale ?? "de", zone) })] : [];

/**
 * Each learner has one inbox thread per task with the trainers: the task, the decisions, and room
 * for questions. Returns the thread, to deliver once the transaction is committed.
 */
export async function postToThread(
  tx: Tx,
  keyring: Keyring,
  input: {
    tenantId: string;
    taskId: string;
    title: string;
    learnerId: string;
    locale: string | null;
    authorId: string;
    body: string;
  },
): Promise<string> {
  const [thread] = await tx<
    { conversationId: string }[]
  >`select conversation_id from lab_task_threads where task_id = ${input.taskId} and user_id = ${input.learnerId}`;
  if (thread) {
    await tx`insert into conversation_members (conversation_id, tenant_id, user_id) values (${thread.conversationId}, ${input.tenantId}, ${input.authorId}) on conflict do nothing`;
    await addMessage(tx, keyring, {
      tenantId: input.tenantId,
      conversationId: thread.conversationId,
      authorId: input.authorId,
      body: input.body,
    });
    return thread.conversationId;
  }
  const conversationId = await startConversation(tx, keyring, {
    tenantId: input.tenantId,
    kind: "direct",
    subject: fill(wordsOf(input.locale).subject, { title: input.title }),
    createdBy: input.authorId,
    memberIds: [input.learnerId],
    body: input.body,
  });
  await tx`insert into lab_task_threads (task_id, user_id, tenant_id, conversation_id) values (${input.taskId}, ${input.learnerId}, ${input.tenantId}, ${conversationId})`;
  return conversationId;
}

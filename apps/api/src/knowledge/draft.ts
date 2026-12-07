import type { DraftSender } from "@academy/contracts";
import { HttpError } from "../errors.js";
import {
  checkSender,
  checkSenderBlocks,
  ROLE_TOKEN,
  SENDER_TOKEN,
  SIGNATURE_TOKEN,
  senderPlaceholder,
  type SenderContext,
} from "./sender-check.js";

/**
 * Drafts from the knowledge (ADR 0540): a text to be sent, whose sender the person chose in a field.
 * The model writes the text with places for the sender (`{{SENDER}}`, `{{ROLE}}`, `{{SIGNATURE}}`)
 * and learns neither the name nor the role; the server keeps that text as the draft's template and
 * fills the places in. A new sender fills the same template again: no new answer, so the facts, open
 * points and promises stay exactly as they were.
 */

/** The version of the draft's form (places and rules), recorded with each draft (ADR 0510). */
export const DRAFT_VERSION = 1;

/** What the model is told for a draft, with the turn: how to write it and where the sender goes. */
export const DRAFT_BLOCK = `<draft>
Write what the person asks for as a draft of a text to be sent (an e-mail, a letter, a reply, a message), in the person's language, and only that text: no remarks before or after it.
The sender is chosen by the person and filled in by the system; you don't know it. Where the sender names themself, write ${SENDER_TOKEN}; where they state their role or function, write ${ROLE_TOKEN}; end with a closing (such as "Kind regards" in the text's language) and, on the line below it, only ${SIGNATURE_TOKEN}. Never write a name or a role in those places yourself, and never take one from the documents. People of the documents may be named in the text where it is about them.
Where the material leaves open something the text needs, write a short placeholder in square brackets rather than inventing it. The draft is not sent or approved by writing it: don't say that it was.
</draft>`;

/** The placeholder for an open role, in the person's language. */
const ROLE_PLACEHOLDER: Record<string, string> = {
  en: "[Your role]",
  de: "[Ihre Funktion]",
  fr: "[Votre fonction]",
  es: "[Su cargo]",
  it: "[Il Suo ruolo]",
  et: "[Teie amet]",
};
export const rolePlaceholder = (language: string | null | undefined): string =>
  ROLE_PLACEHOLDER[(language ?? "").slice(0, 2).toLowerCase()] ?? "[Your role]";

/**
 * The model's draft as the template the server keeps: a name it wrote where the sender introduces
 * themself or signs becomes the sender's place (`checkSender` in draft mode), and a draft without a
 * signature place gets one at its end.
 */
export function draftTemplate(text: string, ctx: SenderContext): string {
  const checked = checkSender(text.trim(), ctx, { draft: true }).text;
  return checked.includes(SIGNATURE_TOKEN) ? checked : `${checked}\n\n${SIGNATURE_TOKEN}`;
}

/** The sender as written into a draft: the name and the role, each a placeholder where not given. */
export function senderLines(
  sender: DraftSender,
  accountName: string | null,
  language: string | null,
): { name: string; role: string; signature: string } {
  const open = senderPlaceholder(language);
  const name =
    sender.kind === "me"
      ? accountName?.trim() || open
      : sender.kind === "named"
        ? sender.name
        : sender.kind === "practice"
          ? (sender.name ?? open)
          : open;
  const given = sender.kind === "open" ? undefined : sender.role;
  return {
    name,
    role: given ?? rolePlaceholder(language),
    // The signature names the role only when one was given: an open role isn't signed with.
    signature: given ? `${name}\n${given}` : name,
  };
}

/** The draft's text for a sender: the template with its places filled in. */
export function renderDraft(
  template: string,
  sender: DraftSender,
  accountName: string | null,
  language: string | null,
): string {
  const { name, role, signature } = senderLines(sender, accountName, language);
  return template.split(SIGNATURE_TOKEN).join(signature).split(SENDER_TOKEN).join(name).split(ROLE_TOKEN).join(role);
}

/** A draft as kept with its message (sealed, in `mentor_messages.ui`). */
export interface DraftRecord {
  type: "draft";
  version: number;
  template: string;
  sender: DraftSender;
  language: string | null;
}

/** A free answer whose sender the server replaced (ADR 0540): the interface says so. */
export interface SenderCheckedRecord {
  type: "sender_checked";
}

/**
 * An answer from the knowledge, its sender seen to by the server (ADR 0540): a draft filled in for its
 * chosen sender, with the record that keeps its template; else the answer checked, with a note when
 * the check changed it. `content` is the model's own turn as replayed later: in a draft it keeps the
 * sender's places, so the model never sees a name there.
 */
export function answerSender(
  answer: { text: string; content: unknown[] },
  who: SenderContext,
  draft: { sender: DraftSender; accountName: string | null } | null,
  knowledge = true,
): { text: string; content: unknown[]; record: DraftRecord | SenderCheckedRecord | null } {
  // Only answers from the knowledge: courses and planning name no sender of documents.
  if (!knowledge) return { text: answer.text, content: answer.content, record: null };
  if (draft) {
    const template = draftTemplate(answer.text, who);
    return {
      text: renderDraft(template, draft.sender, draft.accountName, who.language),
      content: checkSenderBlocks(answer.content, who, { draft: true }),
      record: { type: "draft", version: DRAFT_VERSION, template, sender: draft.sender, language: who.language },
    };
  }
  const checked = checkSender(answer.text, who);
  if (!checked.replaced.length) return { text: answer.text, content: answer.content, record: null };
  return { text: checked.text, content: checkSenderBlocks(answer.content, who), record: { type: "sender_checked" } };
}

/** A draft asked for (ADR 0540): in text only, about the knowledge only; refused otherwise. */
export function checkDraftRequest(
  body: { draft?: unknown; voice?: boolean; partner?: unknown; answer?: unknown },
  scope?: string,
): void {
  if (!body.draft) return;
  if (body.voice || body.partner || body.answer)
    throw new HttpError(400, "draft_text_only", "a draft is written in text only");
  if (scope !== undefined && scope !== "knowledge")
    throw new HttpError(400, "draft_knowledge_only", "drafts are written from the organisation's knowledge only");
}

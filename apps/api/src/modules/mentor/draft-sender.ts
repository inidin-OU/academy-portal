import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import {
  ChangeDraftSenderRequest,
  type DraftSender,
  type MentorMessage,
  type MentorStreamEvent,
  type PlanElement,
} from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import type { PersonKeyring } from "../../crypto/person-keys.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { checkDraftRequest, DRAFT_BLOCK, renderDraft, type DraftRecord } from "../../knowledge/draft.js";
import { checksOf, type AnswerRecord, type ChecksRecord } from "./answer-calc.js";

/**
 * The sender of an answer from the knowledge (ADR 0540), the companion's side: what the check goes
 * by, how a message shows its draft or note, the account's name for "myself", and changing a draft's
 * sender. Kept apart from the companion's long routes file.
 */

/** Fields as the companion seals them (`routes.ts`): the same names, or the person's key can't open them. */
const F_TEXT = "mentor_messages.text";
const F_UI = "mentor_messages.ui";

export { answerSender } from "../../knowledge/draft.js";
export { answerChecked, calcFor } from "./answer-calc.js";

/**
 * What a message's sealed `ui` holds, as the message shows it: planning's element, or for an answer
 * from the knowledge its draft's sender or the note that the server replaced a sender.
 */
export const uiOf = (
  ui: PlanElement | AnswerRecord | ChecksRecord | null,
): Pick<MentorMessage, "ui" | "draft" | "senderChecked" | "calculations" | "figuresChecked"> =>
  !ui
    ? {}
    : ui.type === "draft"
      ? { draft: { sender: ui.sender }, ...checksOf(ui) }
      : ui.type === "sender_checked"
        ? { senderChecked: true, ...checksOf(ui) }
        : ui.type === "checked"
          ? checksOf(ui)
          : { ui };

/** The account's name, for a draft the person sends as themself; it never goes to a model. */
const accountNameOf = async (sql: Sql, user: Claims) =>
  (
    await withTenant(
      sql,
      { tenantId: user.tid, userId: user.sub },
      (tx) => tx<{ name: string }[]>`select name from users where id = ${user.sub}`,
    )
  )[0]?.name ?? null;

type Draft = { sender: DraftSender; accountName: string | null };

/**
 * The draft asked for, with the account's name when the person sends it as themself; refused unless
 * it is about the knowledge and in text only (`checkDraftRequest`).
 */
export async function draftOf(
  sql: Sql,
  body: { draft?: { sender: DraftSender }; voice?: boolean; partner?: unknown; answer?: unknown },
  user: Claims,
  scope: string,
): Promise<Draft | null> {
  checkDraftRequest(body, scope);
  if (!body.draft) return null;
  const { sender } = body.draft;
  return { sender, accountName: sender.kind === "me" ? await accountNameOf(sql, user) : null };
}

/** What the model is told for a draft, with the turn; "" for any other answer. */
export const draftBlock = (draft: Draft | null) => (draft ? DRAFT_BLOCK : "");

/** How streamed text reaches the screen: a draft comes whole, with its sender filled in, so its places are never shown. */
export const deltas =
  (draft: Draft | null, send: (e: MentorStreamEvent) => void) =>
  (text: string): void => {
    if (!draft) send({ type: "delta", text });
  };

interface Row {
  text: string;
  ui: unknown;
}

/**
 * A draft's sender changed: its kept text is written for the new sender, without asking a model
 * again, so its facts, open points and promises stay exactly as they were. The sender is text: it
 * changes nobody's access. Only the person's own answers; one that is no draft is refused.
 */
export async function draftSenderRoutes<R extends Row>(
  app: FastifyInstance,
  deps: {
    sql: Sql;
    personKeys: PersonKeyring;
    guard: { preHandler: preHandlerHookHandler[] };
    open: (tx: Tx, user: Claims, row: R) => Promise<R>;
    view: (row: R) => MentorMessage;
  },
) {
  const { sql, personKeys } = deps;
  app.post("/v1/mentor/messages/:id/sender", deps.guard, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const { sender } = parseBody(ChangeDraftSenderRequest, req.body);
    const user = req.user;
    const accountName = sender.kind === "me" ? await accountNameOf(sql, user) : null;
    const message = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const [row] = await tx<R[]>`
        select * from mentor_messages where id = ${id} and role = 'assistant' and user_id = ${user.sub} for update
      `;
      if (!row) throw notFound("message");
      const m = await deps.open(tx, user, row);
      const draft = m.ui as DraftRecord | null;
      if (draft?.type !== "draft") throw new HttpError(409, "not_a_draft", "this answer is not a draft");
      const kept: DraftRecord = { ...draft, sender };
      const text = renderDraft(draft.template, sender, accountName, draft.language);
      await tx`
        update mentor_messages
        set text = ${await personKeys.encrypt(tx, user.sub, F_TEXT, text)},
            ui = ${tx.json(await personKeys.sealJson(tx, user.sub, F_UI, kept))}
        where id = ${id}
      `;
      return deps.view({ ...m, text, ui: kept });
    });
    return { message };
  });
}

/** What a new answer keeps in its sealed `ui`: planning's element, or a draft or the sender note, with the checks (ADR 0542). */
export const uiToKeep = (
  ui: PlanElement | null,
  record: AnswerRecord | ChecksRecord | null,
): PlanElement | AnswerRecord | ChecksRecord | null => ui ?? record;

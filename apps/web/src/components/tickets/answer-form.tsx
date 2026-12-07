"use client";

/** The answer box under a ticket's thread: the text, prepared answers and notes for those who handle it, files. */
import type { Dispatch, FormEvent, SetStateAction } from "react";
import type { TicketCannedReply, TicketQueue } from "@academy/contracts";
import { Button, Card, Field, Select, Textarea } from "@/components/ui";
import { FilePicker } from "@/components/help/ticket-file-picker";
import { useI18n } from "@/lib/i18n";

/** The answer's draft and the page's handlers for it; the page keeps the state, the box only shows and edits it. */
export interface TicketAnswerFormProps {
  handler: TicketQueue | null;
  body: string;
  setBody: Dispatch<SetStateAction<string>>;
  internal: boolean;
  setInternal: (internal: boolean) => void;
  files: File[];
  setFiles: (files: File[]) => void;
  replies: TicketCannedReply[];
  replyId: string;
  setReplyId: (id: string) => void;
  busy: boolean;
  onAnswer: (e: FormEvent) => Promise<void>;
  onRemoveReply: () => Promise<void>;
  onSaveReply: () => Promise<void>;
}

/**
 * The answer, or an internal note when ticked; those who handle the ticket also pick, insert, remove and save
 * prepared answers here.
 */
export function TicketAnswerForm(props: TicketAnswerFormProps) {
  const { handler, body, setBody, internal, setInternal, files, setFiles, replies, replyId, setReplyId, busy } = props;
  const { t } = useI18n();
  return (
    <Card>
      <form onSubmit={(e) => void props.onAnswer(e)} className="space-y-3">
        <Field
          label={internal ? t("tickets.noteLabel") : t("tickets.answerLabel")}
          hint={internal ? t("tickets.noteHint") : undefined}
        >
          <Textarea required rows={5} maxLength={20_000} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
        {handler && (
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t("tickets.replies.label")}>
              <Select value={replyId} onChange={(e) => setReplyId(e.target.value)}>
                <option value="">{replies.length ? t("tickets.replies.pick") : t("tickets.replies.none")}</option>
                {replies.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Button
              type="button"
              variant="secondary"
              className="px-3 py-1.5"
              disabled={!replyId}
              onClick={() => {
                const r = replies.find((x) => x.id === replyId);
                if (r) setBody((b) => (b.trim() ? `${b.trimEnd()}\n\n${r.body}` : r.body));
              }}
            >
              {t("tickets.replies.insert")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="px-3 py-1.5"
              disabled={!replyId}
              onClick={() => void props.onRemoveReply()}
            >
              {t("tickets.replies.remove")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="px-3 py-1.5"
              disabled={!body.trim()}
              onClick={() => void props.onSaveReply()}
            >
              {t("tickets.replies.save")}
            </Button>
          </div>
        )}
        {handler && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-brand-600"
              checked={internal}
              onChange={(e) => setInternal(e.target.checked)}
            />
            {t("tickets.internal")}
          </label>
        )}
        <FilePicker files={files} onChange={setFiles} />
        <Button type="submit" disabled={busy || !body.trim()}>
          {internal ? t("tickets.saveNote") : t("tickets.sendAnswer")}
        </Button>
      </form>
    </Card>
  );
}

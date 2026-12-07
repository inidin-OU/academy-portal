"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ticketCategories, ticketPriorities, type TicketCategory, type TicketPriority } from "@academy/contracts";
import { FormDialog } from "@/components/form-dialog";
import { FilePicker } from "@/components/help/ticket-file-picker";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n, useLanguageReady } from "@/lib/i18n";
import { platformRequestTexts, ticketAskedFor } from "@/lib/platform-features";
import { useErrorText } from "@/lib/use-error-text";

type Category = Exclude<TicketCategory, "report" | "server" | "privacy">;

/**
 * Opens a ticket: subject, kind, urgency, what happened, files; where the person was goes along.
 * A window over the list of one's tickets (no forms in the page); once sent, the
 * ticket itself opens.
 */
export function NewTicketDialog({
  token,
  base,
  open,
  onClose,
}: {
  token: string;
  base: string;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState<Category>("question");
  const [priority, setPriority] = useState<TicketPriority>("normal");
  const [body, setBody] = useState("");
  // Read once the page shows: a link inside the portal (the "Ask for it in a ticket" button) changes the
  // address only after the new page first renders, so the address isn't read while rendering; the
  // texts wait for the person's language.
  const languageReady = useLanguageReady();
  const filled = useRef(false);
  useEffect(() => {
    if (!languageReady || filled.current) return;
    filled.current = true;
    const asked = ticketAskedFor(window.location.search);
    if (asked.complaint) setCategory("complaint");
    if (!asked.request) return;
    const texts = platformRequestTexts(t, asked.request);
    setSubject((s) => s || texts.subject);
    setBody((b) => b || texts.body);
    // Only once: what the person types afterwards stays theirs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [languageReady]);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    try {
      const from = new URLSearchParams(window.location.search).get("from") ?? undefined;
      const { ticket, messageId } = await api.tickets.create(token, {
        subject: subject.trim(),
        category,
        priority,
        body: body.trim(),
        context: { page: from?.slice(0, 500), userAgent: navigator.userAgent.slice(0, 500) },
      });
      for (const f of files) await api.tickets.upload(token, ticket.id, messageId, f);
      router.push(`${base}/${ticket.id}`);
    } catch (err) {
      setError(errorText(err));
    }
    // Stays open: either with the error, or until the ticket's page replaces this one.
    return false;
  }

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      testId="new-ticket"
      size="lg"
      title={t("tickets.new")}
      intro={t("tickets.newHint")}
      onSubmit={submit}
      submitLabel={t("tickets.send")}
      submitDisabled={subject.trim().length < 3 || !body.trim()}
      error={error}
      dirty={Boolean(subject.trim() || body.trim() || files.length)}
    >
      <Field label={t("tickets.subject")}>
        <Input required minLength={3} maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("tickets.category")}>
          <Select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
            {ticketCategories
              .filter((c) => c !== "report" && c !== "server" && c !== "privacy")
              .map((c) => (
                <option key={c} value={c}>
                  {t(`tickets.categories.${c}`)}
                </option>
              ))}
          </Select>
        </Field>
        <Field label={t("tickets.priority")}>
          <Select value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)}>
            {ticketPriorities.map((p) => (
              <option key={p} value={p}>
                {t(`tickets.priorities.${p}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label={t("tickets.body")} hint={t("tickets.bodyHint")}>
        <Textarea required rows={8} maxLength={20_000} value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <FilePicker files={files} onChange={setFiles} />
    </FormDialog>
  );
}

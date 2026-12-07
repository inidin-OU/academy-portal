"use client";

/**
 * Support tickets (ADR 0026): the list of one scope and the page of one ticket. The page keeps the state and
 * the actions; its sections are parts under tickets/.
 */
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { TicketAssignee, TicketCannedReply, TicketDetail, TicketFile, TicketSummary } from "@academy/contracts";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Notice } from "./auth-card";
import { Badge, Button, Card, ErrorText } from "./ui";
import { askConfirm, askText } from "@/components/dialogs";
import { Fold } from "@/components/fold";
import { TicketRating } from "@/components/help/ticket-rating";
import { eventText, PRIORITY_TONE } from "./tickets/common";
import { StatusBadge } from "./tickets/status-badge";
import { TicketAnswerForm } from "./tickets/answer-form";
import { TicketHandling } from "./tickets/handling-card";
import { TicketHead } from "./tickets/ticket-head";
import { TicketThread } from "./tickets/ticket-thread";

export { StatusBadge } from "./tickets/status-badge";

/** Who looks at the tickets: the person who opened them, the organisation's administrators, the platform's team. */
export type TicketScope = "mine" | "organisation" | "platform";

/** The tickets of one scope, active ones first or all, newest activity first (urgent ones on top). */
export function TicketList({ token, scope, base }: { token: string; scope: TicketScope; base: string }) {
  const { t, relative } = useI18n();
  const errorText = useErrorText();
  const [status, setStatus] = useState<"active" | "all">("active");
  const [tickets, setTickets] = useState<TicketSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setTickets(null);
    api.tickets.list(token, { scope, status }).then(
      (r) => setTickets(r.tickets),
      (e) => setError(errorText(e)),
    );
  }, [token, scope, status, errorText]);
  const handling = scope !== "mine";

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="radiogroup"
          aria-label={t("tickets.filter")}
          className="flex gap-1 rounded-lg bg-slate-100 p-1 text-sm dark:bg-slate-800"
        >
          {(["active", "all"] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={status === s}
              onClick={() => setStatus(s)}
              className={`rounded-md px-3 py-1 ${status === s ? "bg-white font-semibold text-brand-600 shadow-sm dark:bg-slate-900" : "text-slate-500 hover:text-brand-600"}`}
            >
              {t(`tickets.filters.${s}`)}
            </button>
          ))}
        </div>
      </div>
      <ErrorText error={error} />
      {!tickets ? (
        <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : tickets.length === 0 ? (
        <p className="text-sm text-slate-500">{t(status === "active" ? "tickets.noneActive" : "tickets.none")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800" data-testid="tickets">
          {tickets.map((x) => (
            <li key={x.id}>
              <Link
                href={`${base}/${x.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <span className="w-16 shrink-0 text-sm text-slate-500 tabular-nums">#{x.number}</span>
                <span className="min-w-0 flex-1 basis-56">
                  <span className="block truncate font-medium text-brand-600">{x.subject}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {[
                      t(`tickets.categories.${x.category}`),
                      handling
                        ? x.category === "server"
                          ? t("tickets.serverReporter")
                          : x.reporter.name || x.reporter.email
                        : null,
                      handling && scope === "platform" ? x.organisation?.name : null,
                      x.assignee
                        ? t("tickets.assignedTo", { name: x.assignee.name || x.assignee.email })
                        : handling
                          ? t("tickets.unassigned")
                          : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {handling && x.sla.overdue && <Badge tone="amber">{t(`tickets.sla.overdue.${x.sla.overdue}`)}</Badge>}
                {x.priority !== "normal" && (
                  <Badge tone={PRIORITY_TONE[x.priority]}>{t(`tickets.priorities.${x.priority}`)}</Badge>
                )}
                {x.escalated && <Badge tone="brand">{t("tickets.escalated")}</Badge>}
                {handling && x.rating !== null && (
                  <span className="text-xs text-amber-600" aria-label={t("tickets.rating.stars", { count: x.rating })}>
                    {"★".repeat(x.rating)}
                  </span>
                )}
                <StatusBadge status={x.status} />
                <span className="w-32 shrink-0 text-right text-xs text-slate-500">{relative(x.updatedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/**
 * One ticket: its thread (notes marked), files, history, an answer box; for those who handle it,
 * status, priority, who is on it and (the organisation) handing it on to the platform.
 */
export function TicketView({ token, id, back }: { token: string; id: string; back: { href: string; label: string } }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [assignees, setAssignees] = useState<TicketAssignee[]>([]);
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [replies, setReplies] = useState<TicketCannedReply[]>([]);
  const [replyId, setReplyId] = useState("");
  const [mergeInto, setMergeInto] = useState("");
  const [merging, setMerging] = useState(false);

  const load = useCallback(() => {
    api.tickets.get(token, id).then(
      (r) => setTicket(r.ticket),
      (e) => setError(errorText(e)),
    );
  }, [token, id, errorText]);
  useEffect(load, [load]);
  const handler = ticket?.access.handler ?? null;
  useEffect(() => {
    if (handler)
      api.tickets.assignees(token, id).then(
        (r) => setAssignees(r.assignees),
        () => setAssignees([]),
      );
  }, [handler, token, id]);
  const loadReplies = useCallback(() => {
    if (handler)
      api.tickets.replies(token, handler).then(
        (r) => setReplies(r.replies),
        () => setReplies([]),
      );
  }, [handler, token]);
  useEffect(loadReplies, [loadReplies]);

  async function saveReply() {
    const title = (await askText(t("tickets.replies.titlePrompt")))?.trim();
    if (!title || !handler) return;
    try {
      await api.tickets.addReply(token, { queue: handler, title, body: body.trim() });
      setNotice(t("tickets.replies.saved"));
      loadReplies();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function removeReply() {
    if (!handler || !replyId || !(await askConfirm(t("tickets.replies.removeConfirm")))) return;
    try {
      await api.tickets.removeReply(token, handler, replyId);
      setReplyId("");
      loadReplies();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function run(fn: () => Promise<{ ticket: TicketDetail }>, done?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setTicket((await fn()).ticket);
      if (done) setNotice(done);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function answer(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const r = await api.tickets.reply(token, id, { body: body.trim(), internal });
      for (const f of files) await api.tickets.upload(token, id, r.messageId, f);
      setBody("");
      setFiles([]);
      setInternal(false);
      return files.length ? api.tickets.get(token, id) : r;
    });
  }

  const download = (f: TicketFile) =>
    void api.tickets.file(token, id, f.id).then(
      (blob) => saveBlob(blob, f.filename),
      (e) => setError(errorText(e)),
    );

  if (!ticket)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const { access } = ticket;
  const fromServer = ticket.category === "server";
  const person = (p: { name: string; email: string } | null) =>
    p ? p.name || p.email : fromServer ? t("tickets.serverReporter") : t("tickets.someone");
  const canAnswer = !access.readOnly && !(ticket.status === "closed" && !handler);

  return (
    <div className="space-y-6">
      <TicketHead ticket={ticket} back={back} handler={handler} fromServer={fromServer} person={person} />
      {notice && <Notice>{notice}</Notice>}
      <ErrorText error={error} />

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <div className="space-y-4">
          <TicketThread messages={ticket.messages} person={person} download={download} />

          {canAnswer && (
            <TicketAnswerForm
              handler={handler}
              body={body}
              setBody={setBody}
              internal={internal}
              setInternal={setInternal}
              files={files}
              setFiles={setFiles}
              replies={replies}
              replyId={replyId}
              setReplyId={setReplyId}
              busy={busy}
              onAnswer={answer}
              onRemoveReply={removeReply}
              onSaveReply={saveReply}
            />
          )}
        </div>

        <aside className="space-y-4">
          {handler && (
            <TicketHandling
              token={token}
              id={id}
              ticket={ticket}
              assignees={assignees}
              busy={busy}
              run={run}
              merging={merging}
              setMerging={setMerging}
              mergeInto={mergeInto}
              setMergeInto={setMergeInto}
            />
          )}
          {access.canRate && (
            <TicketRating
              token={token}
              ticket={ticket}
              disabled={busy}
              onRated={(next) => {
                setTicket(next);
                setNotice(t("tickets.rating.thanks"));
              }}
            />
          )}
          {access.reporter && !handler && ticket.status !== "closed" && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void run(() => api.tickets.update(token, id, { status: "closed" }), t("tickets.closedDone"))
              }
            >
              {t("tickets.close")}
            </Button>
          )}
          {(ticket.context.page || (handler && ticket.context.userAgent)) && (
            <Fold title={t("tickets.context")}>
              <div className="space-y-1 text-xs text-slate-500">
                {ticket.context.page && <p className="break-all">{t("tickets.page", { page: ticket.context.page })}</p>}
                {handler && ticket.context.userAgent && <p className="break-words">{ticket.context.userAgent}</p>}
              </div>
            </Fold>
          )}
          <Fold title={t("tickets.history")} count={ticket.events.length}>
            <ol className="space-y-2 text-xs" data-testid="ticket-history">
              {ticket.events.map((e, i) => (
                <li key={i}>
                  <span className="block text-slate-700 dark:text-slate-200">{eventText(t, e, assignees)}</span>
                  <span className="text-slate-500">
                    {person(e.actor)} · {dateTime(e.at)}
                  </span>
                </li>
              ))}
            </ol>
          </Fold>
        </aside>
      </div>
    </div>
  );
}

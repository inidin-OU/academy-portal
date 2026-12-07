"use client";

/** A conversation: its context, its row in the list, the thread and the composer. */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  type ConversationContext,
  type ConversationDetail,
  type ConversationSummary,
  type InboxPerson,
} from "@academy/contracts";
import { Badge, Button, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { can, isStaff, useAuth } from "@/lib/auth";
import { useRoleNames } from "@/lib/roles";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useRealtimeClient } from "@/lib/realtime";
import { useErrorText } from "@/lib/use-error-text";
import { Notice } from "../auth-card";
import { ReportDialog } from "../report-content";
import { askConfirm } from "@/components/dialogs";
import { READ_EVENT, TYPING_SHOWN_MS, useInboxEvents, clock, contextHref } from "./events";

export function ContextCard({ context }: { context: ConversationContext }) {
  const { t } = useI18n();
  const href = contextHref(context);
  if (!href) return null;
  const where = context.sessionId
    ? (context.sessionTitle ?? t("inbox.liveSession"))
    : [context.courseTitle, context.learningObjectTitle].filter(Boolean).join(" › ");
  const at =
    context.slide !== undefined
      ? t("inbox.atSlide", { n: context.slide + 1 })
      : context.positionMs !== undefined
        ? t("inbox.atTime", { time: clock(context.positionMs) })
        : null;
  return (
    <Link
      href={href}
      className="block rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm hover:border-teal-400 dark:border-slate-700 dark:bg-slate-800/50"
    >
      <span className="text-slate-500">{t(context.sessionId ? "inbox.fromLive" : "inbox.askedIn")}</span>{" "}
      <span className="font-medium">{where}</span>
      {at && <span className="text-slate-500"> · {at}</span>}
      <span className="ml-1 text-teal-700 dark:text-teal-400">{t("inbox.open")} →</span>
    </Link>
  );
}

export const KIND_TONE = { direct: "slate", question: "amber", live: "brand" } as const;

export function ConversationRow({
  c,
  active,
  onOpen,
}: {
  c: ConversationSummary;
  active: boolean;
  onOpen: () => void;
}) {
  const { t, relative } = useI18n();
  const names = c.members.map((m) => m.name).join(", ") || t("inbox.onlyYou");
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? "true" : undefined}
      className={`block w-full rounded-xl px-3 py-2.5 text-left ${active ? "bg-teal-50 dark:bg-teal-950" : "hover:bg-slate-50 dark:hover:bg-slate-800"}`}
    >
      <div className="flex items-center gap-2">
        <span className={`min-w-0 flex-1 truncate text-sm ${c.unread ? "font-semibold" : "font-medium"}`}>{names}</span>
        <span className="shrink-0 text-xs text-slate-400">{relative(c.lastMessageAt)}</span>
      </div>
      <div className="mt-0.5 flex items-center gap-2">
        {c.kind !== "direct" && <Badge tone={KIND_TONE[c.kind]}>{t(`inbox.kinds.${c.kind}` as MessageKey)}</Badge>}
        <span className="min-w-0 flex-1 truncate text-sm text-slate-700 dark:text-slate-300">{c.subject}</span>
        {c.unread > 0 && (
          <span className="shrink-0 rounded-full bg-teal-600 px-1.5 text-xs font-semibold text-white">{c.unread}</span>
        )}
      </div>
      {c.lastMessage && (
        <p className="mt-0.5 truncate text-xs text-slate-500">
          {c.lastMessage.author && `${c.lastMessage.author}: `}
          {c.lastMessage.preview}
        </p>
      )}
    </button>
  );
}

export function Thread({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const roleNames = useRoleNames();
  const errorText = useErrorText();
  const [thread, setThread] = useState<ConversationDetail | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  /** Who else is typing now: their names, each until a while after their last sign of it. */
  const [typing, setTyping] = useState<Record<string, string>>({});
  const typingTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const end = useRef<HTMLDivElement>(null);
  const realtime = useRealtimeClient();

  /** Clears "is typing" for one person, or for everyone. */
  const stopTyping = useCallback((userId?: string) => {
    const timers = typingTimers.current;
    // A copy: the loop deletes from the map.
    for (const [u, timer] of Array.from(timers)) {
      if (userId && u !== userId) continue;
      clearTimeout(timer);
      timers.delete(u);
    }
    setTyping((cur) => (userId ? Object.fromEntries(Object.entries(cur).filter(([u]) => u !== userId)) : {}));
  }, []);
  useEffect(() => () => stopTyping(), [stopTyping]);

  const load = useCallback(() => {
    if (!session) return;
    api.conversation(session.token, id).then(
      (c) => {
        setThread(c);
        onChanged();
        window.dispatchEvent(new Event(READ_EVENT));
      },
      (err) => setError(errorText(err)),
    );
  }, [session, id, onChanged, errorText]);
  useEffect(() => {
    setThread(null);
    stopTyping();
    load();
  }, [load, stopTyping]);
  // The others, as it happens (ADR 0424): a new message, typing, reading.
  useInboxEvents((e) => {
    if (e.conversationId !== id) return;
    if (e.kind === "inbox") {
      stopTyping();
      load();
    } else if (e.kind === "inbox_typing") {
      setTyping((cur) => ({ ...cur, [e.userId]: e.name }));
      clearTimeout(typingTimers.current.get(e.userId));
      typingTimers.current.set(
        e.userId,
        setTimeout(() => stopTyping(e.userId), TYPING_SHOWN_MS),
      );
    } else {
      setThread((cur) =>
        cur
          ? { ...cur, readBy: [...cur.readBy.filter((r) => r.userId !== e.userId), { userId: e.userId, at: e.at }] }
          : cur,
      );
    }
  });
  const typingNames = Object.values(typing);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [thread?.messages.length, typingNames.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!session || !reply.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.replyToConversation(session.token, id, reply.trim());
      setReply("");
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleBlock(m: InboxPerson, blocked: boolean) {
    if (!session) return;
    if (!blocked && !(await askConfirm(t("messages.blockConfirm", { name: m.name })))) return;
    setError(null);
    try {
      await (blocked ? api.unblock(session.token, m.id) : api.block(session.token, m.id));
      setNotice(t(blocked ? "messages.unblocked" : "messages.blocked", { name: m.name }));
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  if (!thread) return <ErrorText error={error} />;
  // The organisation's administrators can't be blocked; their messages can be reported.
  const blockable = thread.members.filter((m) => !can(m, "manageOrg"));
  // "Read" under one's last message: by whom of the others, once they opened it since (ADR 0424).
  const lastMine = [...thread.messages].reverse().find((m) => m.author?.id === session?.user.id);
  const readers = lastMine
    ? thread.members.filter((m) => thread.readBy.some((r) => r.userId === m.id && r.at >= lastMine.createdAt))
    : [];
  const readLine = !readers.length
    ? null
    : thread.members.length === 1
      ? t("messages.seen")
      : readers.length === thread.members.length
        ? t("inbox.readByAll")
        : t("inbox.readBy", { names: readers.map((m) => m.name).join(", ") });
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <h2 className="text-lg font-semibold">{thread.subject}</h2>
        <p className="text-sm text-slate-500">
          {t("inbox.with")} {thread.members.map((m) => `${m.name} (${roleNames(m)})`).join(", ") || t("inbox.onlyYou")}
        </p>
        {blockable.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {blockable.map((m) => {
              const blocked = thread.blocked.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  className="text-slate-500 hover:text-red-600 hover:underline"
                  onClick={() => void toggleBlock(m, blocked)}
                >
                  {t(blocked ? "messages.unblock" : "messages.block", { name: m.name })}
                </button>
              );
            })}
          </div>
        )}
        <ContextCard context={thread.context} />
      </div>
      {notice && <Notice>{notice}</Notice>}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto py-4">
        {thread.messages.map((m) => {
          const mine = m.author?.id === session?.user.id;
          return (
            <div key={m.id} className={`flex flex-wrap ${mine ? "justify-end" : ""}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${mine ? "bg-teal-600 text-white" : "bg-slate-100 dark:bg-slate-800"}`}
              >
                <p className={`text-xs ${mine ? "text-white/80" : "text-slate-500"}`}>
                  {mine ? t("inbox.you") : (m.author?.name ?? t("inbox.formerMember"))} · {dateTime(m.createdAt)}
                </p>
                <p className="mt-1 text-sm whitespace-pre-wrap">{m.body}</p>
                {!mine && (
                  <button
                    type="button"
                    className="mt-1 text-xs text-slate-500 hover:underline"
                    onClick={() => setReporting(m.id)}
                    aria-haspopup="dialog"
                  >
                    {t("messages.report")}
                  </button>
                )}
                {/* The shared report dialog (ADR 0332): a notice the organisation decides first, with receipt and decision by email. */}
                {reporting === m.id && (
                  <ReportDialog
                    kind="message"
                    id={m.id}
                    label={m.author?.name}
                    onClose={(ref) => {
                      setReporting(null);
                      if (ref !== null) setNotice(t("notices.sent", { ref }));
                    }}
                  />
                )}
              </div>
              {readLine && m.id === lastMine?.id && (
                <p className="mt-1 w-full text-right text-xs text-slate-400">{readLine}</p>
              )}
            </div>
          );
        })}
        {typingNames.length > 0 && (
          <p className="text-xs text-slate-500 italic" aria-live="polite">
            {typingNames.length === 1
              ? t("inbox.typing", { name: typingNames[0]! })
              : t("inbox.typingSeveral", { names: typingNames.join(", ") })}
          </p>
        )}
        <div ref={end} />
      </div>
      {thread.canReply ? (
        <form onSubmit={send} className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
          <Textarea
            rows={3}
            value={reply}
            onChange={(e) => {
              setReply(e.target.value);
              // The others see it (ADR 0424); the gateway passes it on at most every two seconds.
              if (e.target.value.trim() && thread.kind !== "live") realtime?.typing(id, "inbox");
            }}
            placeholder={t("inbox.replyPlaceholder")}
            aria-label={t("inbox.reply")}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send(e);
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <ErrorText error={error} />
            <Button type="submit" disabled={busy || !reply.trim()} className="ml-auto">
              {t("inbox.send")}
            </Button>
          </div>
        </form>
      ) : (
        <p className="border-t border-slate-200 pt-3 text-sm text-slate-500 dark:border-slate-800">
          {t("inbox.noReplyLive")}
        </p>
      )}
    </div>
  );
}

export function Composer({
  initialTo = [],
  onSent,
  onCancel,
}: {
  initialTo?: InboxPerson[];
  onSent: (id: string) => void;
  onCancel: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const roleNames = useRoleNames();
  const errorText = useErrorText();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<InboxPerson[]>([]);
  const [to, setTo] = useState<InboxPerson[]>(initialTo);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(
      () =>
        void api.inboxPeople(session.token, q.trim() || undefined).then(
          (r) => setFound(r.people),
          () => {},
        ),
      200,
    );
    return () => clearTimeout(timer);
  }, [session, q]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const { id } = await api.startConversation(session.token, {
        recipientIds: to.map((p) => p.id),
        subject: subject.trim(),
        body: body.trim(),
      });
      onSent(id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const options = found.filter((p) => !to.some((x) => x.id === p.id));
  return (
    <form onSubmit={send} className="space-y-4">
      <h2 className="text-lg font-semibold">{t("inbox.newMessage")}</h2>
      <Field label={t("inbox.to")} hint={!isStaff(session?.user) ? t("inbox.toHintLearner") : undefined}>
        <div className="space-y-2">
          {to.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {to.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setTo((s) => s.filter((x) => x.id !== p.id))}
                  className="rounded-full bg-teal-50 px-2.5 py-1 text-sm text-teal-800 hover:bg-teal-100 dark:bg-teal-950 dark:text-teal-200"
                  aria-label={t("inbox.removeRecipient", { name: p.name })}
                >
                  {p.name} ×
                </button>
              ))}
            </div>
          )}
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("inbox.searchPeople")} />
          {options.length > 0 && (
            <ul className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700">
              {options.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setTo((s) => [...s, p])}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <span>{p.name}</span>
                    <span className="text-xs text-slate-500">{roleNames(p)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Field>
      <Field label={t("inbox.subject")}>
        <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} required />
      </Field>
      <Field label={t("inbox.message")}>
        <Textarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} maxLength={10_000} required />
      </Field>
      <ErrorText error={error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !to.length || !subject.trim() || !body.trim()}>
          {t("inbox.send")}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

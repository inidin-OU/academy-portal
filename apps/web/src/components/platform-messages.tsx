"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  topics,
  type PlatformConversationDetail,
  type PlatformConversationSummary,
  type PlatformMessageEvent,
} from "@academy/contracts";
import { Badge, Button, ErrorText, Textarea } from "@/components/ui";
import { Notice } from "@/components/auth-card";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { accountOfToken, useConnectionState, useRealtimeClient, useTopic } from "@/lib/realtime";

/** Fired in this tab when a conversation with the platform was read here, so the menu's count follows. */
export const PLATFORM_READ_EVENT = "academy:platform-messages-read";

/** What happens in the person's conversations with the platform's team, as it happens. */
export function usePlatformEvents(token: string | null, onEvent: (e: PlatformMessageEvent) => void) {
  const account = token ? accountOfToken(token) : null;
  useTopic(account ? topics.account(account) : null, (data) => {
    const e = data as PlatformMessageEvent | null;
    if (e && typeof e === "object" && "kind" in e && String(e.kind).startsWith("platform_")) onEvent(e);
  });
}

/** How long "is typing" stays up after the last sign of it. */
const TYPING_SHOWN_MS = 5_000;

/** A conversation with the platform's team in a list. */
export function PlatformConversationRow({
  c,
  active,
  onOpen,
}: {
  c: PlatformConversationSummary;
  active: boolean;
  onOpen: () => void;
}) {
  const { t, relative } = useI18n();
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? "true" : undefined}
      className={`block w-full rounded-xl px-3 py-2.5 text-left ${active ? "bg-teal-50 dark:bg-teal-950" : "hover:bg-slate-50 dark:hover:bg-slate-800"}`}
    >
      <div className="flex items-center gap-2">
        <span className={`min-w-0 flex-1 truncate text-sm ${c.unread ? "font-semibold" : "font-medium"}`}>
          {t("messages.platformTeam")}
        </span>
        <span className="shrink-0 text-xs text-slate-400">{relative(c.lastMessageAt)}</span>
      </div>
      <div className="mt-0.5 flex items-center gap-2">
        <Badge tone="brand">{t("messages.platform")}</Badge>
        <span className="min-w-0 flex-1 truncate text-sm text-slate-700 dark:text-slate-300">{c.subject}</span>
        {c.unread > 0 && (
          <span className="shrink-0 rounded-full bg-teal-600 px-1.5 text-xs font-semibold text-white">{c.unread}</span>
        )}
      </div>
      {c.lastMessage && <p className="mt-0.5 truncate text-xs text-slate-500">{c.lastMessage.preview}</p>}
    </button>
  );
}

/** A small form to report a message, with an optional reason. */
export function ReportForm({
  onReport,
  onCancel,
}: {
  onReport: (reason: string) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mt-2 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void onReport(reason.trim()).finally(() => setBusy(false));
      }}
    >
      <Textarea
        rows={2}
        maxLength={2000}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={t("messages.reportReason")}
        aria-label={t("messages.reportReason")}
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} className="px-3 py-1 text-xs">
          {t("messages.reportSend")}
        </Button>
        <Button type="button" variant="ghost" className="px-3 py-1 text-xs" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

/** One conversation with the platform's team: messages, an answer box; the person can report the team's messages. */
export function PlatformThread({ token, id, onChanged }: { token: string; id: string; onChanged: () => void }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [thread, setThread] = useState<PlatformConversationDetail | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const end = useRef<HTMLDivElement>(null);
  const realtime = useRealtimeClient();
  const live = useConnectionState() === "open";

  const load = useCallback(() => {
    api.platformMessages.get(token, id).then(
      (c) => {
        setThread(c);
        onChanged();
        window.dispatchEvent(new Event(PLATFORM_READ_EVENT));
      },
      (err) => setError(errorText(err)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `onChanged` is only told that a load happened; a new callback from the parent must not clear and reload the thread, which would call it again and could loop.
  }, [token, id, errorText]);
  useEffect(() => {
    setThread(null);
    setTyping(null);
    load();
  }, [load]);
  useEveryMinute(load, live);
  useEffect(() => () => clearTimeout(typingTimer.current), []);
  // The other side, as it happens: a new message, typing, reading.
  usePlatformEvents(token, (e) => {
    if (e.conversationId !== id) return;
    if (e.kind === "platform_message") {
      if (e.fromTeam) setTyping(null);
      load();
    } else if (e.kind === "platform_typing" && e.fromTeam) {
      setTyping(e.name);
      clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(null), TYPING_SHOWN_MS);
    } else if (e.kind === "platform_read" && e.side !== "person") {
      setThread((cur) => (cur ? { ...cur, otherReadAt: e.at } : cur));
    }
  });
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [thread?.messages.length, typing]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!reply.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.platformMessages.reply(token, id, reply.trim());
      setReply("");
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!thread) return <ErrorText error={error} />;
  const mine = (fromTeam: boolean) => !fromTeam;
  // "Read" under the last message of mine the other side has seen since.
  const lastMine = [...thread.messages].reverse().find((m) => mine(m.fromTeam));
  const seen = !!lastMine && !!thread.otherReadAt && thread.otherReadAt >= lastMine.createdAt;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-1 border-b border-slate-200 pb-3 dark:border-slate-800">
        <h2 className="text-lg font-semibold">{thread.subject}</h2>
        <p className="text-sm text-slate-500">{t("messages.withTeam")}</p>
      </div>
      {notice && <Notice>{notice}</Notice>}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto py-4">
        {thread.messages.map((m) => (
          <div key={m.id} className={`flex flex-wrap ${mine(m.fromTeam) ? "justify-end" : ""}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${mine(m.fromTeam) ? "bg-teal-600 text-white" : "bg-slate-100 dark:bg-slate-800"}`}
            >
              <p className={`text-xs ${mine(m.fromTeam) ? "text-white/80" : "text-slate-500"}`}>
                {m.fromTeam
                  ? t("messages.teamMember", { name: m.author ?? t("messages.platformTeam") })
                  : (m.author ?? t("inbox.formerMember"))}{" "}
                · {dateTime(m.createdAt)}
              </p>
              <p className="mt-1 text-sm whitespace-pre-wrap">{m.body}</p>
              {m.fromTeam &&
                (reporting === m.id ? (
                  <ReportForm
                    onCancel={() => setReporting(null)}
                    onReport={async (reason) => {
                      try {
                        await api.platformMessages.report(token, id, m.id, reason);
                        setReporting(null);
                        setNotice(t("messages.reportedPlatform"));
                      } catch (err) {
                        setError(errorText(err));
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="mt-1 text-xs text-slate-500 hover:underline"
                    onClick={() => setReporting(m.id)}
                  >
                    {t("messages.report")}
                  </button>
                ))}
            </div>
            {seen && m.id === lastMine!.id && (
              <p className="mt-1 w-full text-right text-xs text-slate-400">{t("messages.seen")}</p>
            )}
          </div>
        ))}
        {typing && (
          <p className="text-xs text-slate-500 italic" aria-live="polite">
            {t("messages.typingTeam", { name: typing })}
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
              // The gateway passes it on at most every two seconds.
              if (e.target.value.trim()) realtime?.typing(id);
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
          {t("messages.readOnly")}
        </p>
      )}
    </div>
  );
}

/**
 * Pages left open stay current: while the live channel is down (or not yet up), the list and an
 * open conversation refresh every minute while visible; with it, events bring the changes.
 */
function useEveryMinute(load: () => void, live: boolean) {
  useEffect(() => {
    if (live) return;
    const tick = () => document.visibilityState === "visible" && load();
    const timer = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load, live]);
}

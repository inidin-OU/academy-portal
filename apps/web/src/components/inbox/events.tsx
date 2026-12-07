"use client";

/** The inbox's live events, its unread count and where a conversation's context leads. */
import { useCallback, useEffect, useState } from "react";
import { topics, type ConversationContext, type InboxEvent } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useConnectionState, useTopic } from "@/lib/realtime";
import { PLATFORM_READ_EVENT, usePlatformEvents } from "../platform-messages";

/** Fired in this tab when a conversation was read here, so the menu's count follows. */
export const READ_EVENT = "academy:inbox-read";

/** How long "is typing" stays up after the last sign of it. */
export const TYPING_SHOWN_MS = 5_000;

/** What happens in the signed-in person's inbox conversations in their organisation, as it happens (ADR 0424). */
export function useInboxEvents(onEvent: (e: InboxEvent) => void) {
  const { session } = useAuth();
  useTopic(
    session && session.kind !== "account" ? topics.user(session.user.tenantId, session.user.id) : null,
    (data) => {
      const d = data as InboxEvent | null;
      if (
        d &&
        typeof d === "object" &&
        typeof d.conversationId === "string" &&
        (d.kind === "inbox" || d.kind === "inbox_typing" || d.kind === "inbox_read")
      )
        onEvent(d);
    },
  );
}

/**
 * Calls `onChange` with the conversation whenever a message arrives in the signed-in person's inbox:
 * in their organisation, or from the platform's team (and when one of those was read in another tab).
 */
export function useInboxChanges(onChange: (conversationId: string) => void) {
  const { session } = useAuth();
  useInboxEvents((e) => {
    if (e.kind === "inbox") onChange(e.conversationId);
  });
  usePlatformEvents(session?.token ?? null, (e) => {
    if (e.kind !== "platform_typing") onChange(e.conversationId);
  });
}

/** Unread messages, for the menu. */
export function UnreadBadge() {
  const { session } = useAuth();
  const { t } = useI18n();
  const [unread, setUnread] = useState(0);
  const load = useCallback(() => {
    if (!session) return;
    const none = { unread: 0 };
    // A session without an organisation has only the platform's messages.
    const organisation =
      session.kind === "account" ? Promise.resolve(none) : api.inboxUnread(session.token).catch(() => none);
    const platform = api.platformMessages.unread(session.token).catch(() => none);
    void Promise.all([organisation, platform]).then(([a, b]) => setUnread(a.unread + b.unread));
  }, [session]);
  useEffect(() => {
    load();
    window.addEventListener(READ_EVENT, load);
    window.addEventListener(PLATFORM_READ_EVENT, load);
    return () => {
      window.removeEventListener(READ_EVENT, load);
      window.removeEventListener(PLATFORM_READ_EVENT, load);
    };
  }, [load]);
  useInboxChanges(load);
  // While the live channel is down, the count looks again every minute while the page is visible.
  const live = useConnectionState() === "open";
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
  if (!unread) return null;
  return (
    <span
      className="ml-auto rounded-full bg-teal-600 px-2 py-0.5 text-xs font-semibold text-white"
      aria-label={t("inbox.unread", { count: unread })}
    >
      {unread > 99 ? "99+" : unread}
    </span>
  );
}

export const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Link back to where a question was asked: the lesson, at the slide or video position. */
export function contextHref(c: ConversationContext): string | null {
  if (!c.courseId || !c.learningObjectId) return c.sessionId ? `/live/${c.sessionId}` : null;
  const at = c.slide !== undefined ? `?slide=${c.slide + 1}` : c.positionMs !== undefined ? `?t=${c.positionMs}` : "";
  return `/learn/${c.courseId}/${c.learningObjectId}${at}`;
}

"use client";

/** The inbox (ADR 0424): the view here; its events and unread count, a conversation's thread and contacts in inbox/. */

import { useCallback, useEffect, useState } from "react";
import { type ConversationSummary, type InboxPerson, type PlatformConversationSummary } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { MascotStill } from "@/components/mascot";
import { api } from "@/lib/api";
import { isStaff, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { PlatformConversationRow, PlatformThread } from "./platform-messages";
import { useInboxChanges } from "./inbox/events";
import { ConversationRow, Thread, Composer } from "./inbox/thread";
import { Contacts } from "./inbox/contacts";

export { useInboxChanges, UnreadBadge, contextHref } from "./inbox/events";

/** The inbox: conversations on the left, the open one (or a new message) on the right. */
export function InboxView({
  initialId,
  initialPlatformId = null,
}: {
  initialId: string | null;
  initialPlatformId?: string | null;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [list, setList] = useState<ConversationSummary[] | null>(null);
  const [platform, setPlatform] = useState<PlatformConversationSummary[]>([]);
  const [open, setOpen] = useState<string | null>(initialId);
  const [openPlatform, setOpenPlatform] = useState<string | null>(initialPlatformId);
  // A new message, perhaps already to someone picked under Contacts.
  const [composing, setComposing] = useState<false | InboxPerson[]>(false);
  const [tab, setTab] = useState<"conversations" | "contacts">("conversations");
  const [error, setError] = useState<string | null>(null);
  // Without an organisation there is only what the platform's team writes.
  const organisation = session?.kind !== "account";

  const load = useCallback(() => {
    if (!session) return;
    if (session.kind === "account") setList([]);
    else
      api.inbox(session.token).then(
        (r) => setList(r.conversations),
        (err) => setError(errorText(err)),
      );
    api.platformMessages.list(session.token).then(
      (r) => setPlatform(r.conversations),
      () => setPlatform([]),
    );
  }, [session, errorText]);
  useEffect(load, [load]);
  useInboxChanges(load);

  const select = (id: string | null) => {
    setOpen(id);
    setOpenPlatform(null);
    setComposing(false);
    window.history.replaceState(null, "", id ? `/inbox?c=${id}` : "/inbox");
  };
  const selectPlatform = (id: string) => {
    setOpen(null);
    setOpenPlatform(id);
    setComposing(false);
    window.history.replaceState(null, "", `/inbox?p=${id}`);
  };

  const detail = composing || open || openPlatform;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("inbox.title")}</h1>
          <p className="mt-1 text-sm text-slate-500">{t(subtitleKey(organisation, isStaff(session?.user)))}</p>
        </div>
        {organisation && (
          <Button
            onClick={() => {
              setComposing([]);
              setOpen(null);
            }}
          >
            {t("inbox.newMessage")}
          </Button>
        )}
      </div>
      <ErrorText error={error} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Card className={`p-2 ${detail ? "hidden lg:block" : ""}`}>
          {organisation && tabsElement(t, tab, setTab)}
          {tab === "contacts" && organisation ? (
            <Contacts
              onWrite={(p) => {
                setComposing([p]);
                setOpen(null);
                setOpenPlatform(null);
              }}
            />
          ) : list === null ? null : list.length === 0 && platform.length === 0 ? (
            <p className="flex items-center gap-3 p-4 text-sm text-slate-500">
              <MascotStill slot="pose.empty-box" size={48} />
              {t("inbox.empty")}
            </p>
          ) : (
            <div className="max-h-[70vh] space-y-0.5 overflow-y-auto">
              {platform.map((c) => (
                <PlatformConversationRow
                  key={c.id}
                  c={c}
                  active={c.id === openPlatform}
                  onOpen={() => selectPlatform(c.id)}
                />
              ))}
              {list.map((c) => (
                <ConversationRow key={c.id} c={c} active={c.id === open} onOpen={() => select(c.id)} />
              ))}
            </div>
          )}
        </Card>
        <Card className={`p-4 ${detail ? "" : "hidden lg:block"}`}>
          {detail && (
            <button
              type="button"
              onClick={() => select(null)}
              className="mb-3 text-sm text-teal-700 hover:underline lg:hidden dark:text-teal-400"
            >
              ← {t("inbox.back")}
            </button>
          )}
          {composing ? (
            <Composer
              key={composing.map((p) => p.id).join()}
              initialTo={composing}
              onSent={(id) => {
                setTab("conversations");
                load();
                select(id);
              }}
              onCancel={() => setComposing(false)}
            />
          ) : open ? (
            <div className="h-[65vh]">
              <Thread id={open} onChanged={load} />
            </div>
          ) : openPlatform && session ? (
            <div className="h-[65vh]">
              <PlatformThread token={session.token} id={openPlatform} onChanged={load} />
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-slate-500">{t("inbox.pick")}</p>
          )}
        </Card>
      </div>
    </div>
  );
}

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];
/** The list's two tabs. */
type Tab = "conversations" | "contacts";

/** The subtitle: platform messages only without an organisation, else for learners or staff. */
const subtitleKey = (organisation: boolean, staff: boolean) =>
  !organisation ? "messages.subtitlePlatform" : !staff ? "inbox.subtitleLearner" : "inbox.subtitleStaff";

/** The list's tabs: conversations and contacts. */
function tabsElement(t: T, tab: Tab, setTab: (tab: Tab) => void) {
  return (
    <div role="tablist" className="mb-2 flex gap-1 border-b border-slate-200 px-1 dark:border-slate-800">
      {(["conversations", "contacts"] as const).map((k) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={tab === k}
          onClick={() => setTab(k)}
          className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === k ? "border-teal-600 text-teal-700 dark:text-teal-400" : "border-transparent text-slate-500 hover:text-slate-700"}`}
        >
          {t(`inbox.tabs.${k}`)}
        </button>
      ))}
    </div>
  );
}

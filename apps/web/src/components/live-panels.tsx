"use client";
// The live room's side panels: who is in the session (with moderation), and the chat, questions, polls and notes.
import { useState } from "react";
import type { LiveSessionState, Participant, PresenceMember } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { useAction, useLiveErrorText } from "./live-actions";
import { Icon, initials, type IconName } from "./live-room/shell";
import { Button, ErrorText, Input } from "./ui";
import { askConfirm } from "@/components/dialogs";
import type { Api } from "./live-talk-panels";

export { ChatPanel, QuestionsPanel, PollsPanel } from "./live-talk-panels";
export { NotesPanel } from "./live-notes-panel";

export { useAction, useLiveErrorText };

const PEOPLE_FILTERS = ["all", "hands", "speaking", "presenters", "rooms", "away"] as const;
type PeopleFilter = (typeof PEOPLE_FILTERS)[number];

/**
 * Who is in the session: search, filters, and per person what they may do and are doing
 * (hand raised, may speak, presenting, which room); moderators act on them from here.
 */
export function PeoplePanel({
  state,
  members,
  moderator,
  lead,
  actions,
}: {
  state: LiveSessionState;
  members: PresenceMember[];
  /** Host, admins and presenters: mute, speaking rights, camera off, remove, rooms. */
  moderator: boolean;
  /** Host and admins: also choose presenters and moderate them. */
  lead: boolean;
  actions: Api;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PeopleFilter>("all");
  const rooms = state.session.breakoutRooms;
  const roomName = (n: number) => rooms.find((r) => r.number === n)?.name ?? t("live.people.room", { room: n });
  const { error, run } = useAction();
  const present = new Set(members.map((m) => m.userId));
  const live = state.session.status === "live";
  const sfu = state.media.transport === "livekit";
  const presentingId = state.session.presenting?.userId ?? null;
  const presenters = state.participants.filter((p) => p.onStage).length;
  const speaks = (p: Participant) => p.role !== "attendee" || p.maySpeak;

  const matches: Record<PeopleFilter, (p: Participant) => boolean> = {
    all: (p) => present.has(p.userId),
    hands: (p) => present.has(p.userId) && p.handRaised,
    speaking: (p) => present.has(p.userId) && speaks(p),
    presenters: (p) => present.has(p.userId) && p.role !== "attendee",
    rooms: (p) => present.has(p.userId) && p.breakoutRoom !== null,
    away: (p) => !present.has(p.userId),
  };
  const counts = Object.fromEntries(
    PEOPLE_FILTERS.map((f) => [f, state.participants.filter(matches[f]).length]),
  ) as Record<PeopleFilter, number>;
  const needle = query.trim().toLocaleLowerCase();
  // Raised hands first, then the host and presenters; by name within each.
  const rank = (p: Participant) => (p.handRaised ? 0 : p.role === "host" ? 1 : p.role === "presenter" ? 2 : 3);
  const shown = state.participants
    .filter(matches[filter])
    .filter((p) => !needle || p.name.toLocaleLowerCase().includes(needle))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));

  const menu = (p: Participant) => {
    const presenter = p.role === "presenter";
    const items: { label: string; danger?: boolean; disabled?: boolean; act: () => Promise<unknown> }[] = [];
    // Speaking rights matter for attendees only, and need the media server to be enforced.
    if (sfu && p.role === "attendee") {
      items.push(
        p.maySpeak
          ? { label: t("live.people.revokeSpeaking"), act: () => actions.allowSpeaking(p.userId, false) }
          : { label: t("live.people.allowSpeaking"), act: () => actions.allowSpeaking(p.userId, true) },
      );
    }
    if (presenter || p.maySpeak || !sfu)
      items.push({ label: t("live.people.mute"), act: () => actions.mute(p.userId) });
    if (sfu && p.role === "attendee" && p.maySpeak)
      items.push({ label: t("live.people.muteLocked"), act: () => actions.mute(p.userId, true) });
    items.push({ label: t("live.people.cameraOff"), act: () => actions.cameraOff(p.userId) });
    if (lead) {
      items.push(
        presenter
          ? { label: t("live.people.removePresenter"), act: () => actions.stage(p.userId, false) }
          : {
              label: t("live.people.makePresenter"),
              disabled: presenters >= state.media.maxPublishers,
              act: () => actions.stage(p.userId, true),
            },
      );
    }
    if (rooms.length > 0) {
      items.push({
        label: t("live.breakouts.mainRoom"),
        disabled: p.breakoutRoom === null,
        act: () => actions.moveToRooms([{ userId: p.userId, room: null }]),
      });
      for (const r of rooms) {
        items.push({
          label: t("live.rooms.moveTo", { room: roomName(r.number) }),
          disabled: p.breakoutRoom === r.number,
          act: () => actions.moveToRooms([{ userId: p.userId, room: r.number }]),
        });
      }
    }
    items.push({
      label: t("live.people.removeFromSession"),
      danger: true,
      act: async () => {
        if (await askConfirm(t("live.people.removeConfirm", { name: p.name })))
          await actions.removeParticipant(p.userId);
      },
    });
    return (
      <details className="relative shrink-0">
        <summary
          className="cursor-pointer list-none rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100"
          aria-label={t("live.people.actionsFor", { name: p.name })}
          title={t("live.people.actionsFor", { name: p.name })}
        >
          ⋯
        </summary>
        <div className="absolute right-0 z-10 mt-1 max-h-80 w-60 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {items.map((item) => (
            <button
              key={item.label}
              disabled={item.disabled}
              onClick={(e) => {
                (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                void run(item.act);
              }}
              className={`block w-full px-3 py-1.5 text-left text-sm hover:bg-slate-100 disabled:opacity-50 ${item.danger ? "text-red-600" : ""}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </details>
    );
  };

  const status = (icon: IconName, label: string, tone: string) => (
    <span
      title={label}
      aria-label={label}
      role="img"
      className={`flex size-6 items-center justify-center rounded-full ${tone}`}
    >
      <Icon name={icon} className="size-3.5" />
    </span>
  );
  const row = (p: Participant) => {
    const here = present.has(p.userId);
    // Moderators act on attendees; on presenters only when leading. Never on the host or themselves.
    const canModerate =
      moderator && live && here && p.role !== "host" && p.userId !== state.me.userId && (p.role === "attendee" || lead);
    return (
      <li key={p.userId} className={`flex items-center gap-2.5 py-2 text-sm ${here ? "" : "opacity-60"}`}>
        <span className="relative shrink-0">
          <span className="flex size-9 items-center justify-center rounded-full bg-[#1a3865] text-xs font-semibold text-white">
            {initials(p.name)}
          </span>
          <span
            className={`absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-white ${here ? "bg-emerald-500" : "bg-slate-300"}`}
            aria-hidden
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">
            {p.userId === state.me.userId ? t("live.people.you", { name: p.name }) : p.name}
          </span>
          <span className="block truncate text-xs text-slate-500">{factsOf(t, p, here, roomName)}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {p.handRaised && (
            <span
              role="img"
              aria-label={t("live.people.handRaised")}
              title={t("live.people.handRaised")}
              className="text-base"
            >
              ✋
            </span>
          )}
          {presentingId === p.userId && status("screen", t("live.people.presentingNow"), "bg-teal-50 text-teal-700")}
          {speaks(p)
            ? status("mic", t("live.people.maySpeak"), "bg-[#eef3fa] text-[#1a3865]")
            : status("micOff", t("live.people.listens"), "text-slate-400")}
          {/* The usual answer to a raised hand, one click away. */}
          {canModerate && p.handRaised && sfu && p.role === "attendee" && !p.maySpeak && (
            <Button
              variant="ghost"
              className="px-2 py-1 text-xs"
              onClick={() => run(() => actions.allowSpeaking(p.userId, true))}
            >
              {t("live.people.allowSpeaking")}
            </Button>
          )}
          {canModerate && menu(p)}
        </span>
      </li>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 border-b border-[#e1e8f3] p-3">
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("live.people.search")}
          aria-label={t("live.people.search")}
        />
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("live.people.filter")}>
          {PEOPLE_FILTERS.filter((f) => f === "all" || f === filter || counts[f] > 0).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`rounded-full px-2.5 py-1 text-xs ${filter === f ? "bg-[#1a3865] text-white" : "bg-[#eef3fa] text-[#3d4f6b] hover:bg-[#dbe5f3]"}`}
            >
              {t(`live.people.filters.${f}`)} {counts[f]}
            </button>
          ))}
        </div>
      </div>
      <ErrorText error={error} />
      <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto px-3">
        {shown.length ? shown.map(row) : <li className="py-3 text-sm text-slate-500">{t("live.people.noMatch")}</li>}
      </ul>
    </div>
  );
}

/** A person's line under the name: host or presenter, the breakout room, and whether they left. */
function factsOf(t: ReturnType<typeof useI18n>["t"], p: Participant, here: boolean, roomName: (n: number) => string) {
  return [
    p.role === "host" ? t("live.people.host") : p.role === "presenter" ? t("live.people.presenter") : null,
    p.breakoutRoom !== null ? roomName(p.breakoutRoom) : null,
    here ? null : t("live.people.left"),
  ]
    .filter(Boolean)
    .join(" · ");
}

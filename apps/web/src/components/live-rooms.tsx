"use client";

// Breakout rooms in a live session: opening them, moving people between them, visiting and closing them.
import { useEffect, useState, type DragEvent } from "react";
import type { LiveSessionState, Participant, PresenceMember } from "@academy/contracts";
import type { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useAction } from "./live-actions";
import { Icon, initials } from "./live-room/shell";
import { Button, ErrorText, Input } from "./ui";

type Api = ReturnType<typeof api.live>;

const DURATIONS = [5, 10, 15, 20, 30, 45, 60];
const EXTEND_MINUTES = 5;

/** Milliseconds until `at`, ticking every second (null without `at`). */
export function useTimeLeft(at: string | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!at) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [at]);
  return at ? Math.max(0, Date.parse(at) - now) : null;
}

/** Time left as a clock, minutes and seconds (m:ss). */
export const clockOf = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const DRAG_TYPE = "application/x-academy-participant";

/** One person in a room as a chip: dragged to another room when they may be moved; a raised hand shows. */
function chipElement(t: ReturnType<typeof useI18n>["t"], p: Participant, canMove: boolean, meId: string) {
  return (
    <li
      key={p.userId}
      draggable={canMove}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, p.userId);
        e.dataTransfer.effectAllowed = "move";
      }}
      className={`flex items-center gap-1.5 rounded-full border border-[#e1e8f3] bg-white py-0.5 pr-2.5 pl-0.5 text-xs ${canMove ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <span className="flex size-6 items-center justify-center rounded-full bg-[#1a3865] text-[10px] font-semibold text-white">
        {initials(p.name)}
      </span>
      <span className="max-w-32 truncate">{p.userId === meId ? t("live.people.you", { name: p.name }) : p.name}</span>
      {p.handRaised && <span aria-label={t("live.people.handRaised")}>✋</span>}
    </li>
  );
}

/**
 * Breakout rooms for moderators: open them (how many, spread or by hand, for how long), then
 * drag people between rooms, visit one, message all of them, give them more time, close them.
 */
export function RoomsPanel({
  state,
  members,
  lead,
  actions,
}: {
  state: LiveSessionState;
  members: PresenceMember[];
  lead: boolean;
  actions: Api;
}) {
  const { t } = useI18n();
  const { error, run } = useAction();
  const [count, setCount] = useState(2);
  const [distribute, setDistribute] = useState(true);
  const [minutes, setMinutes] = useState<number | "">(15);
  const [message, setMessage] = useState("");
  const [renaming, setRenaming] = useState<{ room: number; name: string } | null>(null);
  const [over, setOver] = useState<number | "main" | null>(null);
  const present = new Set(members.map((m) => m.userId));
  const here = state.participants.filter((p) => present.has(p.userId));
  const rooms = state.session.breakoutRooms;
  const left = useTimeLeft(state.session.breakoutsEndAt);
  const live = state.session.status === "live";
  const roomName = (n: number) => rooms.find((r) => r.number === n)?.name ?? t("live.people.room", { room: n });
  // Moderators move attendees and themselves; the host and admins anyone (but the host).
  const movable = (p: Participant) =>
    p.userId === state.me.userId || p.role === "attendee" || (lead && p.role !== "host");

  const move = (userId: string, room: number | null) => run(() => actions.moveToRooms([{ userId, room }]));
  const drop = (room: number | null) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const userId = e.dataTransfer.getData(DRAG_TYPE);
    const p = here.find((x) => x.userId === userId);
    if (p && p.breakoutRoom !== room) void move(userId, room);
  };
  const zone = (key: number | "main") => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOver(key);
    },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: drop(key === "main" ? null : key),
  });
  const chip = (p: Participant) => chipElement(t, p, movable(p), state.me.userId);

  if (!live) return <p className="p-3 text-sm text-slate-500">{t("live.rooms.notLive")}</p>;

  if (!state.session.breakoutsOpen) {
    return (
      <div className="space-y-4 p-3 text-sm">
        <ErrorText error={error} />
        <p className="text-xs text-slate-500">{t("live.people.breakoutsHint")}</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-xs font-semibold text-slate-500">
            <span>{t("live.people.rooms")}</span>
            <Input type="number" min={2} max={20} value={count} onChange={(e) => setCount(Number(e.target.value))} />
          </label>
          <label className="space-y-1 text-xs font-semibold text-slate-500">
            <span>{t("live.rooms.duration")}</span>
            <select
              value={minutes}
              onChange={(e) => setMinutes(e.target.value ? Number(e.target.value) : "")}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal text-slate-900"
            >
              {DURATIONS.map((m) => (
                <option key={m} value={m}>
                  {t("live.rooms.minutes", { count: m })}
                </option>
              ))}
              <option value="">{t("live.rooms.noLimit")}</option>
            </select>
          </label>
        </div>
        <fieldset className="space-y-1.5">
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name="distribute"
              checked={distribute}
              onChange={() => setDistribute(true)}
              className="mt-0.5"
            />
            <span>
              {t("live.rooms.auto")}
              <span className="block text-xs text-slate-500">
                {t("live.rooms.autoHint", { count: here.filter((p) => p.role === "attendee").length })}
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name="distribute"
              checked={!distribute}
              onChange={() => setDistribute(false)}
              className="mt-0.5"
            />
            <span>
              {t("live.rooms.manual")}
              <span className="block text-xs text-slate-500">{t("live.rooms.manualHint")}</span>
            </span>
          </label>
        </fieldset>
        <Button onClick={() => run(() => actions.openBreakouts(count, distribute, minutes || undefined))}>
          {t("live.people.openBreakouts")}
        </Button>
      </div>
    );
  }

  const main = here.filter((p) => p.breakoutRoom === null);
  const box = (key: number | "main") =>
    `rounded-xl border p-2.5 transition ${over === key ? "border-teal-500 bg-teal-50" : "border-[#e1e8f3] bg-[#f8fafd]"}`;
  return (
    <div className="space-y-3 p-3 text-sm">
      <ErrorText error={error} />
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#eef3fa] px-3 py-2">
        <Icon name="rooms" className="size-4 text-[#1a3865]" />
        <span className="font-medium">
          {left === null
            ? t("live.rooms.running", { count: rooms.length })
            : left > 0
              ? t("live.rooms.timeLeft", { time: clockOf(left) })
              : t("live.rooms.timeUp")}
        </span>
        <span className="flex-1" />
        <Button
          variant="ghost"
          className="px-2 py-1 text-xs"
          onClick={() => run(() => actions.breakoutTimer(Math.ceil((left ?? 0) / 60000) + EXTEND_MINUTES))}
        >
          {t("live.rooms.extend", { count: EXTEND_MINUTES })}
        </Button>
        {left !== null && (
          <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => run(() => actions.breakoutTimer(null))}>
            {t("live.rooms.noLimit")}
          </Button>
        )}
      </div>
      <p className="text-xs text-slate-500">{t("live.rooms.dragHint")}</p>
      <section {...zone("main")} className={box("main")} aria-label={t("live.breakouts.mainRoom")}>
        <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
          {t("live.breakouts.mainRoom")} · {main.length}
        </h3>
        <ul className="flex flex-wrap gap-1.5">
          {main.length ? main.map(chip) : <li className="text-xs text-slate-500">{t("live.breakouts.empty")}</li>}
        </ul>
      </section>
      {rooms.map((r) => {
        const inside = here.filter((p) => p.breakoutRoom === r.number);
        const mine = state.me.breakoutRoom === r.number;
        return (
          <section key={r.number} {...zone(r.number)} className={box(r.number)} aria-label={roomName(r.number)}>
            <div className="mb-2 flex items-center gap-2">
              {renaming?.room === r.number ? (
                <form
                  className="flex flex-1 gap-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = renaming.name.trim();
                    if (name) void run(() => actions.renameRoom(r.number, name));
                    setRenaming(null);
                  }}
                >
                  <Input
                    autoFocus
                    value={renaming.name}
                    maxLength={80}
                    onChange={(e) => setRenaming({ room: r.number, name: e.target.value })}
                    aria-label={t("live.rooms.rename")}
                  />
                  <Button type="submit" variant="secondary" className="px-2 py-1 text-xs">
                    {t("common.save")}
                  </Button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setRenaming({ room: r.number, name: roomName(r.number) })}
                    title={t("live.rooms.rename")}
                    className="min-w-0 flex-1 truncate text-left font-semibold hover:underline"
                  >
                    {roomName(r.number)} <span className="font-normal text-slate-500">· {inside.length}</span>
                  </button>
                  {r.boardOpen && <Icon name="pen" className="size-4 text-teal-700" />}
                  <Button
                    variant={mine ? "secondary" : "ghost"}
                    className="px-2 py-1 text-xs"
                    onClick={() => move(state.me.userId, mine ? null : r.number)}
                  >
                    {mine ? t("live.breakouts.leave") : t("live.breakouts.visit")}
                  </Button>
                </>
              )}
            </div>
            <ul className="flex min-h-7 flex-wrap gap-1.5">
              {inside.length ? (
                inside.map(chip)
              ) : (
                <li className="text-xs text-slate-500">{t("live.breakouts.empty")}</li>
              )}
            </ul>
          </section>
        );
      })}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const text = message.trim();
          if (text)
            void run(async () => {
              await actions.broadcastToRooms(text);
              setMessage("");
            });
        }}
      >
        <Input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={t("live.breakouts.messagePlaceholder")}
          aria-label={t("live.breakouts.message")}
          maxLength={500}
        />
        <Button type="submit" variant="secondary" disabled={!message.trim()}>
          {t("live.breakouts.send")}
        </Button>
      </form>
      <Button variant="secondary" onClick={() => run(() => actions.closeBreakouts())}>
        {t("live.people.closeBreakouts")}
      </Button>
    </div>
  );
}

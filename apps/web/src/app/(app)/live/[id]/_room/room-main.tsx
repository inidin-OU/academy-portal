// The live room's middle: the notice line, the breakout room's banner, the stage (or the green room
// before the start) with captions and reactions, and the strip of everyone else who sends.
"use client";

import type { LiveSessionState, Participant } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { SelfView } from "@/components/live-media";
import { Stage, VideoTile } from "@/components/live-stage";
import { clockOf } from "@/components/live-rooms";
import { CaptionOverlay, type useLiveCaptions } from "@/components/live-captions";
import { Icon } from "@/components/live-room/shell";
import { Button } from "@/components/ui";
import { presents, type StageView } from "./stage";
import type { RoomActions } from "./use-live-session";
import type { Reaction } from "./use-room-view";

type Run = (fn: () => Promise<unknown>) => Promise<void>;

/** A notice (moderation, breakout rooms) or an error, until closed. */
export function RoomNotice({
  notice,
  error,
  onClose,
}: {
  notice: string | null;
  error: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  if (!(notice || error)) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-20 z-20 flex justify-center px-3">
      <div
        role="status"
        className="pointer-events-auto flex max-w-xl items-start gap-3 rounded-xl border border-[#e1e8f3] bg-white px-4 py-2.5 text-sm shadow-[0_8px_30px_rgba(26,56,101,0.15)]"
      >
        <span className={error ? "text-red-700" : ""}>{error ?? notice}</span>
        <button type="button" onClick={onClose} aria-label={t("common.close")} className="text-[#5b6b84]">
          <Icon name="close" className="size-4" />
        </button>
      </div>
    </div>
  );
}

/** In a breakout room: which room, with whom, until when, and its board. */
function BreakoutBanner({
  stage: { myRoom, myRoomName, roomMates },
  breakoutLeft,
  actions,
  run,
}: {
  stage: StageView;
  breakoutLeft: number | null;
  actions: RoomActions;
  run: Run;
}) {
  const { t } = useI18n();
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-xl bg-teal-50 px-4 py-2 text-sm text-teal-800"
    >
      <span>
        {roomMates.length > 0
          ? t("live.room.inRoomWith", { room: myRoomName, names: roomMates.map((p) => p.name).join(", ") })
          : t("live.room.inRoom", { room: myRoomName })}{" "}
        {breakoutLeft === null ? t("live.room.backSoon") : t("live.rooms.backIn", { time: clockOf(breakoutLeft) })}
      </span>
      {myRoom && (
        <Button
          variant="secondary"
          className="px-2 py-1 text-xs"
          onClick={() => run(() => actions.roomBoard(myRoom.number, !myRoom.boardOpen))}
        >
          {myRoom.boardOpen ? t("live.breakouts.closeBoard") : t("live.breakouts.openBoard")}
        </Button>
      )}
    </div>
  );
}

/** Over the stage: the captions while on, and the reactions as they come. */
function StageOverlay({
  captionsOn,
  captions,
  reactions,
}: {
  captionsOn: boolean;
  captions: ReturnType<typeof useLiveCaptions>;
  reactions: Reaction[];
}) {
  return (
    <>
      {captionsOn && <CaptionOverlay captions={captions} />}
      <div className="pointer-events-none absolute bottom-4 left-4 flex flex-col items-start gap-1" aria-live="polite">
        {reactions.map((r) => (
          <span key={r.key} className="animate-bounce rounded-full bg-white px-2.5 py-1 text-sm shadow">
            {r.emoji} <span className="text-xs text-[#3d4f6b]">{r.name}</span>
          </span>
        ))}
      </div>
    </>
  );
}

export function RoomMain({
  state,
  me,
  live,
  moderator,
  inBreakout,
  local,
  stage,
  gallery,
  captions,
  reactions,
  breakoutLeft,
  actions,
  run,
}: {
  state: LiveSessionState;
  me: Participant;
  live: boolean;
  moderator: boolean;
  inBreakout: boolean;
  /** What I send (my camera in the green room). */
  local: MediaStream | null;
  stage: StageView;
  /** Everyone side by side instead of the speaker. */
  gallery: boolean;
  captions: ReturnType<typeof useLiveCaptions>;
  reactions: Reaction[];
  breakoutLeft: number | null;
  actions: RoomActions;
  run: Run;
}) {
  const { t } = useI18n();
  const { content, featured, stagePeople, galleryPeople, strip } = stage;
  return (
    <main className="flex min-w-0 flex-1 flex-col gap-3">
      {state?.media.transport === "none" && (
        <div role="status" className="rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-900">
          {t("live.room.noMedia")}
        </div>
      )}
      {inBreakout && <BreakoutBanner stage={stage} breakoutLeft={breakoutLeft} actions={actions} run={run} />}
      <div className="min-h-0 flex-1">
        {!live ? (
          <div className="relative size-full overflow-hidden rounded-2xl bg-[#1a3865]">
            {local && presents(me) ? <SelfView stream={local} className="size-full" /> : null}
            <p className="absolute inset-x-0 top-4 mx-auto w-fit max-w-[90%] rounded-xl bg-white/95 px-4 py-2 text-center text-sm shadow">
              {moderator ? t("live.room.greenRoom") : t("live.room.waiting")}
            </p>
          </div>
        ) : (
          <Stage
            content={content}
            presenter={gallery ? null : featured}
            people={gallery ? galleryPeople : inBreakout && !content ? stagePeople : []}
            empty={t("live.room.nobodyOnStage")}
            overlay={<StageOverlay captionsOn={state.session.captions.on} captions={captions} reactions={reactions} />}
          />
        )}
      </div>
      {live && !gallery && strip.length > 0 && (
        <div className="flex h-28 shrink-0 gap-2.5 overflow-x-auto" role="group" aria-label={t("live.room.audience")}>
          {strip.map((p) => (
            <VideoTile
              key={p.userId}
              userId={p.userId}
              stream={p.stream}
              name={p.name}
              local={p.local}
              small
              fill
              role={stage.tileRole(p.userId)}
            />
          ))}
        </div>
      )}
    </main>
  );
}

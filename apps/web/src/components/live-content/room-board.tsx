"use client";

/** A breakout room's whiteboard, which the room's members draw on together; it loads and saves through the room. */
import { useEffect, useRef, useState } from "react";
import type { WhiteboardScene } from "@academy/contracts";
import { useErrorText } from "@/lib/use-error-text";
import { ErrorText } from "../ui";
import type { BoardChannel } from "../whiteboard/live-board";
import { LiveBoard, SAVE_BOARD_AFTER_MS, type Live } from "./shared";

/** A breakout room's own whiteboard: everyone in the room draws, and it is saved as they go. */
export function RoomBoard({
  room,
  name,
  actions,
  board,
}: {
  room: number;
  name: string;
  actions: Live;
  board: BoardChannel;
}) {
  const errorText = useErrorText();
  const [data, setData] = useState<{ whiteboardId: string; scene: WhiteboardScene } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<WhiteboardScene | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    void actions.roomBoardScene(room).then(setData, (e) => setError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The board is loaded once per room; a new `actions` for the same session must not reload it over what is being drawn.
  }, [room, errorText]);
  const save = () => {
    timer.current = null;
    const scene = pending.current;
    pending.current = null;
    if (scene) void actions.saveRoomBoard(room, scene).catch(() => {});
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      save();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Flushes what is left only on unmount; the parent keys this by the room's board, so `room` (and thus the first `save`) stays right for its whole life.
    [],
  );
  if (error)
    return (
      <div className="p-4">
        <ErrorText error={error} />
      </div>
    );
  if (!data) return null;
  return (
    <div className="size-full overflow-hidden rounded-lg bg-white">
      <LiveBoard
        whiteboardId={data.whiteboardId}
        scene={data.scene}
        editable
        name={name}
        channel={board}
        onSave={(scene) => {
          pending.current = scene;
          timer.current ??= setTimeout(save, SAVE_BOARD_AFTER_MS);
        }}
      />
    </div>
  );
}

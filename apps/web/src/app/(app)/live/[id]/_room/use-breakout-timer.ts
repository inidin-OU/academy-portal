// Breakout rooms with a set time: the time left, a minute's warning in the rooms, and closing them
// when it is up.
import { useEffect, useRef } from "react";
import type { AuthResponse, LiveSessionState } from "@academy/contracts";
import { can } from "@/lib/auth";
import type { I18n } from "@/lib/i18n";
import { useTimeLeft } from "@/components/live-rooms";
import type { RoomActions } from "./use-live-session";

export function useBreakoutTimer({
  auth,
  state,
  actions,
  t,
  setNotice,
}: {
  auth: AuthResponse | null;
  state: LiveSessionState | null;
  actions: RoomActions | null;
  t: I18n["t"];
  setNotice: (notice: string | null) => void;
}): number | null {
  // Breakout rooms with a set time: a minute's warning in the rooms; when it is up, moderators'
  // browsers close them (closing twice does no harm).
  const breakoutLeft = useTimeLeft(state?.session.breakoutsOpen ? state.session.breakoutsEndAt : null);
  const warned = useRef<string | null>(null);
  const breakoutEnd = state?.session.breakoutsEndAt ?? null;
  const inRoomNow = state?.me.breakoutRoom != null;
  const moderatesRooms =
    !!state &&
    (state.session.hostId === state.me.userId || state.me.role !== "attendee" || can(auth?.user, "manageOrg"));
  useEffect(() => {
    if (breakoutLeft === null || !breakoutEnd) return;
    if (breakoutLeft <= 60_000 && breakoutLeft > 0 && inRoomNow && warned.current !== breakoutEnd) {
      warned.current = breakoutEnd;
      setNotice(t("live.rooms.oneMinute"));
    }
    if (breakoutLeft === 0 && moderatesRooms && warned.current !== `closed:${breakoutEnd}`) {
      warned.current = `closed:${breakoutEnd}`;
      void actions?.closeBreakouts().catch(() => {});
    }
    // setNotice is the page's state setter (it never changes); it is listed because it comes from the caller.
  }, [breakoutLeft, breakoutEnd, inRoomNow, moderatesRooms, actions, t, setNotice]);
  return breakoutLeft;
}

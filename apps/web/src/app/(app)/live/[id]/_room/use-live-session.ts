// The live session as this viewer sees it: loading and joining, the refetch after a reconnect, the
// attendance heartbeat, the session's actions, and who I am in it.
import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { useRouter } from "next/navigation";
import type { AuthResponse, LiveSessionState } from "@academy/contracts";
import { ApiRequestError, api } from "@/lib/api";
import { can } from "@/lib/auth";
import { useConnectionState } from "@/lib/realtime";

type SetState = Dispatch<SetStateAction<LiveSessionState | null>>;

/** Broadcast updates carry no per-viewer fields, so our own vote/upvote is applied locally. */
function withMyVotes(base: ReturnType<typeof api.live>, setState: SetState) {
  return {
    ...base,
    vote: async (pollId: string, optionId: string) => {
      await base.vote(pollId, optionId);
      setState((s) => s && { ...s, polls: s.polls.map((p) => (p.id === pollId ? { ...p, myVote: optionId } : p)) });
    },
    upvote: async (questionId: string) => {
      const r = await base.upvote(questionId);
      setState(
        (s) =>
          s && { ...s, questions: s.questions.map((q) => (q.id === questionId ? { ...q, votedByMe: r.voted } : q)) },
      );
      return r;
    },
  };
}

export type RoomActions = ReturnType<typeof withMyVotes>;

export function useLiveSession({
  id,
  auth,
  entered,
  errorText,
}: {
  id: string;
  auth: AuthResponse | null;
  /** Through the lobby yet (attendance counts from then). */
  entered: boolean;
  errorText: (e: unknown) => string;
}) {
  const router = useRouter();
  const connection = useConnectionState();
  const [state, setState] = useState<LiveSessionState | null>(null);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);

  const actions = useMemo(() => {
    if (!auth) return null;
    return withMyVotes(api.live(auth.token, id), setState);
  }, [auth, id]);

  const load = useCallback(async () => {
    if (!auth) return;
    try {
      // Past sessions only need the summary; joining them is refused. Cancelled ones have their details page.
      const { status, kind } = (await api.liveSummary(auth.token, id)).session;
      if (kind === "in_person") return router.replace(`/live/${id}/details`);
      if (status === "ended") return setEnded(true);
      if (status === "cancelled") return router.replace(`/live/${id}/details`);
      setState(await api.joinLiveSession(auth.token, id));
    } catch (e) {
      if (e instanceof ApiRequestError && e.code === "ended") setEnded(true);
      else if (e instanceof ApiRequestError && e.code === "removed") setRemoved(true);
      // Not registered yet (a session with a waitlist): its details page has the button to register
      // (else only the bare error would show, with no way on).
      else if (e instanceof ApiRequestError && e.code === "registration_required")
        router.replace(`/live/${id}/details`);
      else setError(errorText(e));
    }
  }, [auth, id, router, errorText]);
  useEffect(() => {
    void load();
  }, [load]);
  // After a reconnect we may have missed events: refetch the full state.
  useEffect(() => {
    if (connection === "open" && state) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetches only after a reconnect; state just tells the first join apart, and a new load already runs through the effect above
  }, [connection]);

  const live = state?.session.status === "live";
  useEffect(() => {
    if (!auth || !entered || !live || removed || state?.session.private) return;
    const connectionId = crypto.randomUUID();
    const beat = () => {
      void api.attendanceHeartbeat(auth.token, id, connectionId).catch(() => {});
    };
    beat();
    const timer = setInterval(beat, 60_000);
    return () => clearInterval(timer);
  }, [auth, id, entered, live, removed, state?.session.private]);
  const me = state?.me;
  // The host and admins lead (and run the recorder).
  const lead = Boolean(auth && state && (state.session.hostId === auth.user.id || can(auth.user, "manageOrg")));
  const inBreakout = Boolean(state?.session.breakoutsOpen && me?.breakoutRoom != null);
  const sfu = state?.media.transport === "livekit";

  /** Runs an action; its error shows in the room's notice. */
  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return {
    state,
    setState,
    actions,
    ended,
    error,
    setError,
    removed,
    setRemoved,
    run,
    live,
    me,
    lead,
    inBreakout,
    sfu,
  };
}

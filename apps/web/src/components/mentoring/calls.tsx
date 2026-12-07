"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { topics, type MentoringCallEvent, type MentoringCallMode, type MentoringWorkspace } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ErrorText } from "@/components/ui";
import { Icon } from "@/components/live-room/shell";

/** How long an unanswered call keeps ringing. */
const RING_MS = 45_000;

export const callHref = (sessionId: string, mode: MentoringCallMode) =>
  `/live/${sessionId}${mode === "voice" ? "?mode=voice" : ""}`;

/** Video and voice call buttons of a workspace (or joining the call that is running). */
export function CallButtons({ workspace: w }: { workspace: MentoringWorkspace }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [declined, setDeclined] = useState(false);
  useTopic(session ? topics.user(session.user.tenantId, session.user.id) : null, (d) => {
    const e = d as MentoringCallEvent;
    if (e.kind === "mentoring.call.declined" && e.workspaceId === w.id) setDeclined(true);
  });
  if (!session || w.status !== "active") return null;
  const start = async (mode: MentoringCallMode) => {
    setBusy(true);
    setError(null);
    try {
      const { sessionId } = await api.startMentoringCall(session.token, w.id, mode);
      router.push(callHref(sessionId, mode));
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  const other = w.role === "mentor" ? w.mentee : w.mentor;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {declined && (
        <span className="text-xs text-[#5b6b84]">{t("mentoring.calls.declined", { name: other.name })}</span>
      )}
      <ErrorText error={error} />
      {w.call ? (
        <button
          type="button"
          onClick={() => router.push(callHref(w.call!.sessionId, "video"))}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#ff6b5f] px-4 text-sm font-semibold text-[#2b0805] hover:bg-[#f2554a]"
        >
          <Icon name="video" className="size-4" />
          {t("mentoring.calls.join")}
        </button>
      ) : (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => void start("voice")}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#e1e8f3] bg-white px-4 text-sm font-medium text-[#142c50] hover:border-teal-500 disabled:opacity-60"
          >
            <Icon name="mic" className="size-4" />
            {t("mentoring.calls.voice")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void start("video")}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-teal-500 px-4 text-sm font-semibold text-[#06211f] hover:bg-teal-600 hover:text-white disabled:opacity-60"
          >
            <Icon name="video" className="size-4" />
            {t("mentoring.calls.video")}
          </button>
        </>
      )}
    </div>
  );
}

/**
 * Rings anywhere in the app when the other one of a mentoring calls: answer (into the call room) or
 * decline (the caller is told). Stops after a while, or once one is in the room.
 */
export function IncomingMentoringCall() {
  const { session } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const path = usePathname();
  const [ringing, setRinging] = useState<Extract<MentoringCallEvent, { kind: "mentoring.call" }> | null>(null);
  useTopic(session ? topics.user(session.user.tenantId, session.user.id) : null, (d) => {
    const e = d as MentoringCallEvent;
    if (e.kind === "mentoring.call" && e.from.id !== session?.user.id) setRinging(e);
  });
  useEffect(() => {
    if (!ringing) return;
    const timer = setTimeout(() => setRinging(null), RING_MS);
    return () => clearTimeout(timer);
  }, [ringing]);
  // Already in that room: nothing to ring.
  const inRoom = ringing && path === `/live/${ringing.sessionId}`;
  if (!session || !ringing || inRoom) return null;
  return (
    <div
      role="alertdialog"
      aria-label={t("mentoring.calls.incoming", { name: ringing.from.name })}
      className="fixed right-4 bottom-4 z-[60] flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-3 rounded-2xl border border-[#e1e8f3] bg-white p-4 text-[#142c50] shadow-[0_16px_40px_rgba(26,56,101,0.25)]"
    >
      <span className="grid size-11 place-items-center rounded-full bg-teal-500 text-[#06211f]">
        <Icon name={ringing.mode === "voice" ? "mic" : "video"} />
      </span>
      <div className="min-w-0">
        <p className="font-semibold">{t("mentoring.calls.incoming", { name: ringing.from.name })}</p>
        <p className="text-xs text-[#5b6b84]">
          {ringing.mode === "voice" ? t("mentoring.calls.voice") : t("mentoring.calls.video")}
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          void api.declineMentoringCall(session.token, ringing.workspaceId, ringing.sessionId).catch(() => {});
          setRinging(null);
        }}
        className="min-h-10 rounded-xl border border-[#e1e8f3] px-3 text-sm hover:bg-[#eef3fa]"
      >
        {t("mentoring.calls.decline")}
      </button>
      <button
        type="button"
        onClick={() => {
          setRinging(null);
          router.push(callHref(ringing.sessionId, ringing.mode));
        }}
        className="min-h-10 rounded-xl bg-teal-500 px-4 text-sm font-semibold text-[#06211f] hover:bg-teal-600 hover:text-white"
      >
        {t("mentoring.calls.answer")}
      </button>
    </div>
  );
}

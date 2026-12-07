"use client";

import type { PresenterState } from "@academy/contracts";
import { LiveBlockedNote } from "@/components/live-provider-approvals";
import { PlatformNotSetUpLine } from "@/components/platform-not-set-up";
import { useI18n } from "@/lib/i18n";

/** m:ss of a number of seconds. */
export const clock = (s: number) =>
  `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

/**
 * Next to the presenter's start button: whether it can start and for how long today, or why not
 * (LiveAvatar not connected, not approved, or the platform's media server not set up yet).
 */
export function PresenterAvailability({ state }: { state: PresenterState | null }) {
  const { t } = useI18n();
  return (
    <>
      <span className="text-slate-400">
        {!state
          ? ""
          : !state.connected
            ? t("studio.presentations.presenter.notConnected")
            : state.blocked || state.platformMissing
              ? null
              : state.maxSessionSeconds < 30
                ? t("studio.presentations.presenter.usedUp")
                : t("studio.presentations.presenter.today", { time: clock(state.remainingSeconds) })}
      </span>
      {state?.platformMissing && (
        <PlatformNotSetUpLine feature="liveMedia" help="presentation-presenter" className="w-full text-slate-400" />
      )}
      {state?.blocked && <LiveBlockedNote block={state.blocked} mode="presenter" className="w-full text-slate-400" />}
    </>
  );
}

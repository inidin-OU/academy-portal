"use client";

/** The status bubble above the headset: the figure, what the mode does, minutes left, notes and the switch of ways. */
import type { MyDictationView } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { LiveBlockedNote } from "../live-provider-approvals";
import { MascotSpeech, MascotStill } from "../mascot";
import type { Phase } from "./common";

/** While the live conversation runs: its badge and, once known, the model speaking. */
function LiveTags({ on, agentOn, liveModel }: { on: boolean; agentOn: boolean; liveModel: string | null }) {
  const { t } = useI18n();
  return (
    <>
      {on && agentOn && (
        <span
          className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white"
          data-testid="conversation-live-badge"
        >
          {t("voice.conversation.live")}
        </span>
      )}
      {on && agentOn && liveModel && (
        <span
          className="font-mono text-[10px] text-brand-700/80 dark:text-brand-100/70"
          data-testid="conversation-live-model"
        >
          {liveModel}
        </span>
      )}
    </>
  );
}

/** The way not taken: turn by turn while live runs, live while turn by turn runs and live is set up. */
function WaySwitch({
  on,
  agentOn,
  agent,
  onTurns,
  onLive,
}: {
  on: boolean;
  agentOn: boolean;
  /** Speech to speech is set up. */
  agent: boolean;
  onTurns: () => void;
  onLive: () => void;
}) {
  const { t } = useI18n();
  return (
    <>
      {on && agentOn && (
        <button type="button" className="underline" onClick={onTurns} data-testid="conversation-turns">
          {t("voice.conversation.turns")}
        </button>
      )}
      {on && !agentOn && agent && (
        <button type="button" className="underline" onClick={onLive} data-testid="conversation-live">
          {t("voice.conversation.agent")}
        </button>
      )}
    </>
  );
}

/** Shown while the mode runs or a note stays; the buttons switch between live and turn by turn. */
export function ConversationStatus({
  on,
  phase,
  note,
  agentOn,
  liveModel,
  partial,
  view,
  onTurns,
  onLive,
}: {
  on: boolean;
  phase: Phase;
  note: string | null;
  /** The live conversation (speech to speech) runs. */
  agentOn: boolean;
  /** The live model speaking (ADR 0237). */
  liveModel: string | null;
  /** What was heard so far. */
  partial: string;
  view: MyDictationView;
  /** Ends the live conversation and goes on turn by turn. */
  onTurns: () => void;
  /** Ends the turn-by-turn conversation and goes on live. */
  onLive: () => void;
}) {
  const { t, number } = useI18n();
  const minutes = view.minutes;
  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute inset-x-2 bottom-full mb-2 rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-900 shadow-sm dark:bg-brand-900 dark:text-brand-100"
      data-testid="conversation-status"
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* The figure follows the conversation (ADR 0368): listens, thinks, speaks while the voice plays.
            It only decorates. */}
        {on &&
          (phase === "speaking" ? (
            <MascotSpeech active level={0} size={28} />
          ) : (
            <MascotStill slot={phase === "thinking" ? "emoji.pondering" : "emoji.listening"} size={28} />
          ))}
        <LiveTags on={on} agentOn={agentOn} liveModel={liveModel} />
        {on && (
          <span className="font-medium">
            {t(`voice.conversation.${phase === "starting" ? "listening" : phase}` as "voice.conversation.listening")}
          </span>
        )}
        {on && minutes.limit !== null && (
          <span className="text-brand-700/80 dark:text-brand-100/70">
            {t("voice.conversation.minutesLeft", { left: number(Math.max(0, minutes.limit - minutes.used)) })}
          </span>
        )}
        {note && <span>{note}</span>}
        <span className="flex-1" />
        {/* Live is the first choice where it is set up (ADR 0235); either way the other can be chosen. */}
        <WaySwitch on={on} agentOn={agentOn} agent={view.agent} onTurns={onTurns} onLive={onLive} />
      </div>
      {partial && on && <p className="mt-1 italic text-slate-600 dark:text-slate-300">„{partial}“</p>}
      {agentOn && <p className="mt-1 text-slate-500">{t("voice.conversation.agentHint")}</p>}
      {on && !agentOn && view.agentBlocked && <LiveBlockedNote block={view.agentBlocked} className="mt-1" />}
    </div>
  );
}

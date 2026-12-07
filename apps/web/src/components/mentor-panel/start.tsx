"use client";

/** What the panel shows before the first message: the note on sensitive data and the empty conversations. */
import type { MentorConversation } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Button } from "../ui";
import { MascotStill } from "../mascot";
import { EMPTY_POSE, PLAN_STARTERS, SUGGESTIONS } from "./common";

/** The note that health and other special categories of data do not belong here (ADR 0318). */
export function SensitiveNotice({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <div
      className="flex items-start gap-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300"
      data-testid="companion-sensitive-notice"
    >
      <p className="min-w-0 flex-1">{t("mentor.sensitive.text")}</p>
      <button
        type="button"
        className="shrink-0 font-medium text-brand-700 underline hover:no-underline dark:text-brand-100"
        onClick={onClose}
      >
        {t("mentor.sensitive.close")}
      </button>
    </div>
  );
}

/** An empty conversation with the language partner: speaking or writing is chosen first. */
export function PracticeEmpty({
  speakable,
  planning,
  onSpeak,
  onWrite,
}: {
  /** Dictation is available, so speaking can be offered. */
  speakable: boolean | undefined;
  planning: boolean;
  onSpeak: () => void;
  onWrite: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-3" data-testid="practice-empty">
      <MascotStill slot="role.languages.pose" size={72} />
      {/* How to practise is asked first: speaking turns the headset and microphone on, and the partner opens aloud (ADR 0219 addendum). */}
      <p className="text-slate-500">{t(speakable ? "mentor.practice.choose" : "mentor.practice.empty")}</p>
      <div className="flex flex-wrap gap-2">
        {speakable && !planning && (
          <Button type="button" onClick={onSpeak} data-testid="practice-start-voice">
            {t("mentor.practice.speak")}
          </Button>
        )}
        <Button
          type="button"
          variant={speakable ? "secondary" : undefined}
          onClick={onWrite}
          data-testid="practice-start"
        >
          {t(speakable ? "mentor.practice.write" : "mentor.practice.start")}
        </Button>
      </div>
    </div>
  );
}

/** An empty conversation with the companion: the figure of its area and a few starters to pick. */
export function MentorEmpty({
  scope,
  planning,
  onPick,
}: {
  scope: MentorConversation["scope"];
  planning: boolean;
  /** A starter was clicked, with its text. */
  onPick: (text: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-3" data-testid="mentor-empty">
      <MascotStill slot={EMPTY_POSE[scope] ?? "pose.idea"} size={72} />
      {planning && <p className="text-base font-semibold">{t("mentor.plan.ask")}</p>}
      <p className="text-slate-500">{t(planning ? "mentor.plan.empty" : "mentor.empty")}</p>
      <p className="text-xs font-medium text-slate-500">{t("mentor.tryOne")}</p>
      <div className="flex flex-wrap gap-2">
        {(planning
          ? PLAN_STARTERS.map((k) => t(`mentor.plan.starters.${k}`))
          : SUGGESTIONS.map((k) => t(`mentor.suggestions.${k}`))
        ).map((text) => (
          <button
            key={text}
            type="button"
            onClick={() => onPick(text)}
            className="rounded-full border border-slate-300 px-3 py-1 text-left text-xs text-slate-700 hover:border-brand-500 hover:text-brand-700 dark:border-slate-700 dark:text-slate-300 dark:hover:text-brand-100"
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

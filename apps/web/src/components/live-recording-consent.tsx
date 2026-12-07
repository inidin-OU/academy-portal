"use client";

import type { LiveSession, MyRecordingConsent } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { PrivacyLinks } from "./privacy-links";
import { Button } from "./ui";

/**
 * Asking a participant before a live session records them (ADR 0309): what is recorded and what
 * not, what for, who sees it, how long it is kept, that it is never published, advertised with or
 * used to train AI, and how to change one's mind. Agreeing and taking part without being recorded
 * are offered side by side, with the same weight: not agreeing is no reason to leave.
 */
export function RecordingConsentPanel({
  session,
  consent,
  host,
  busy,
  onAgree,
  onDecline,
  onLater,
}: {
  session: LiveSession;
  consent: MyRecordingConsent;
  /** The one about to start the recording (they agree to the same words). */
  host?: boolean;
  busy?: boolean;
  onAgree: () => void;
  onDecline: () => void;
  /** Close without choosing: not recorded until a choice is made. */
  onLater?: () => void;
}) {
  const { t } = useI18n();
  const days = session.recordingKeepDays ?? 90;
  const facts: [string, string][] = [
    [t("live.recordingConsent.what"), t("live.recordingConsent.whatText")],
    [t("live.recordingConsent.notWhat"), t("live.recordingConsent.notWhatText")],
    [t("live.recordingConsent.why"), t("live.recordingConsent.whyText")],
    [t("live.recordingConsent.who"), t("live.recordingConsent.whoText")],
    [t("live.recordingConsent.howLong"), t("live.recordingConsent.howLongText", { days })],
    [t("live.recordingConsent.never"), t("live.recordingConsent.neverText")],
    [t("live.recordingConsent.change"), t("live.recordingConsent.changeText")],
  ];
  return (
    <div className="space-y-4 text-sm">
      <p>
        {host
          ? t("live.recordingConsent.introHost")
          : session.recordingScope === "presenters"
            ? t("live.recordingConsent.introPresenters")
            : t("live.recordingConsent.intro")}
      </p>
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[max-content_1fr]">
        {facts.map(([term, text]) => (
          <div key={term} className="contents">
            <dt className="font-medium text-[#142c50]">{term}</dt>
            <dd className="text-[#3d4f6b]">{text}</dd>
          </div>
        ))}
      </dl>
      <details className="rounded-xl bg-[#f4f7fb] p-3">
        <summary className="cursor-pointer font-medium">{t("live.recordingConsent.words")}</summary>
        <p className="mt-2 text-[#3d4f6b]">
          {t("live.recordingConsent.text", { organisation: consent.organisation, days })}
        </p>
      </details>
      {/* Who is responsible (ADR 0312): the organisation running the session first, then the platform. */}
      <PrivacyLinks purpose="live" className="text-xs text-[#5b6b84]" />
      <div className="flex flex-wrap gap-2">
        {/* The same weight for both answers. */}
        <Button variant="secondary" disabled={busy} onClick={onAgree}>
          {host ? t("live.recordingConsent.agreeAndStart") : t("live.recordingConsent.agree")}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onDecline}>
          {t("live.recordingConsent.decline")}
        </Button>
      </div>
      {onLater && (
        <button type="button" onClick={onLater} className="text-xs text-[#5b6b84] underline">
          {t("live.recordingConsent.later")}
        </button>
      )}
    </div>
  );
}

/** Where I stand, and the way to change it: withdraw, or agree after all. */
export function RecordingConsentStatus({
  session,
  consent,
  busy,
  onAgree,
  onWithdraw,
}: {
  session: LiveSession;
  consent: MyRecordingConsent;
  busy?: boolean;
  onAgree?: () => void;
  onWithdraw: () => void;
}) {
  const { t, dateTime } = useI18n();
  if (session.recordingMode === "off") return null;
  if (!consent.asked) return <p className="text-sm text-[#3d4f6b]">{t("live.recordingConsent.statusNotAsked")}</p>;
  return (
    <div className="space-y-2 text-sm">
      <p className="text-[#3d4f6b]">
        {consent.decision === "agreed"
          ? t("live.recordingConsent.statusAgreed", { date: dateTime(consent.decidedAt!) })
          : consent.decision === "declined"
            ? t("live.recordingConsent.statusDeclined")
            : t("live.recordingConsent.statusPending")}
      </p>
      {consent.decision === "agreed" ? (
        <Button variant="secondary" disabled={busy} onClick={onWithdraw}>
          {t("live.recordingConsent.withdraw")}
        </Button>
      ) : (
        onAgree && (
          <Button variant="secondary" disabled={busy} onClick={onAgree}>
            {t("live.recordingConsent.agreeNow")}
          </Button>
        )
      )}
    </div>
  );
}

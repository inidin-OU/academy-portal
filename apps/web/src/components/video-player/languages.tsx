"use client";
/**
 * The subtitle language choice of the video player: the original transcript or one of the translated tracks. Its
 * own part because both of the player's looks show it.
 */
import type { VideoDetail } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

/** The subtitle language select; "" is the original transcript. */
export function SubtitleLanguages({
  video,
  subLang,
  setSubLang,
  stage,
}: {
  video: VideoDetail;
  subLang: string;
  setSubLang: (language: string) => void;
  stage: boolean;
}) {
  const { t } = useI18n();
  return (
    <select
      value={subLang}
      onChange={(e) => setSubLang(e.target.value)}
      aria-label={t("learn.video.subtitleLanguage")}
      className={
        stage
          ? "rounded-lg border border-[#d5deeb] bg-white px-2 py-1.5"
          : "rounded-md border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
      }
    >
      <option value="">{t("learn.video.original", { language: video.language.toUpperCase() })}</option>
      {video.captionTracks.map((c) => (
        <option key={c.language} value={c.language}>
          {c.language}
        </option>
      ))}
    </select>
  );
}

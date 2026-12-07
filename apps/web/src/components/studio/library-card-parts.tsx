// A library card's picture (or its player) and its facts: kind, status, provider, where it is used and by whom.
import type { LibraryItem } from "@academy/contracts";
import { AiBadge } from "@/components/ai-badge";
import { HlsVideo } from "@/components/hls-video";
import { Badge } from "@/components/ui";
import { formatTime } from "@/components/video-player";
import { apiUrl } from "@/lib/api";
import type { useI18n } from "@/lib/i18n";

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];

/** The recording's picture, or its player while it plays; its length in the corner when not playing. */
export function pictureElement(item: LibraryItem, playing: boolean, title: string) {
  const picture = item.thumbnailUrl ?? item.waveformUrl;
  return (
    <div className="relative overflow-hidden rounded-lg bg-slate-900">
      {playing && item.playbackUrl ? (
        <HlsVideo playbackUrl={item.playbackUrl} posterUrl={picture} label={title} className="aspect-video" />
      ) : picture ? (
        <img
          src={apiUrl(picture)}
          alt=""
          className={`aspect-video w-full ${item.thumbnailUrl ? "object-cover" : "object-contain p-4"}`}
        />
      ) : (
        <div className="aspect-video" />
      )}
      {item.durationMs !== null && !playing && (
        <span className="absolute right-2 bottom-2 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white tabular-nums">
          {formatTime(item.durationMs)}
        </span>
      )}
    </div>
  );
}

/** What the card says about the recording: badges, title, where it is used, who made it and why it failed. */
export function factsElement(item: LibraryItem, t: T, title: string) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="brand">{t(`studio.kinds.${item.kind}`)}</Badge>
        {item.status !== "ready" && (
          <Badge tone={item.status === "failed" ? "amber" : "slate"}>{t(`studio.status.${item.status}`)}</Badge>
        )}
        {item.derivedFrom && <Badge>{t("studio.version")}</Badge>}
        <AiBadge provider={item.aiProvider} />
        {item.likenessRevokedAt && (
          <span title={t("studio.likenessRevokedHint")}>
            <Badge tone="amber">{t("studio.likenessRevoked")}</Badge>
          </span>
        )}
      </div>
      {item.likenessRevokedAt && (
        <p className="text-xs text-amber-700 dark:text-amber-400">{t("studio.likenessRevokedHint")}</p>
      )}
      <p className="font-medium break-words">{title}</p>
      <p className="text-xs text-slate-500">
        {item.usedIn
          ? t("studio.usedIn", { course: item.usedIn.courseTitle, item: item.usedIn.title })
          : t("studio.unused")}
        {item.createdBy && <> · {t("studio.by", { name: item.createdBy })}</>}
      </p>
      {item.status === "failed" && item.error && <p className="text-xs text-red-600">{item.error}</p>}
    </div>
  );
}

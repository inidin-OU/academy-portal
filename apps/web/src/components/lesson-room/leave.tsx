"use client";
/**
 * The way out of the lesson room: back to the course page, or, when the course was started from another learning
 * platform (cmi5), back there. Its own part because the room shows it while loading and when ready.
 */
import Link from "next/link";
import type { useCmi5Exit } from "@/components/cmi5-exit";
import { Icon } from "@/components/live-room/shell";
import { useI18n } from "@/lib/i18n";

/** The leave button of the room's header. */
export function LeaveButton({ cmi5, courseId }: { cmi5: ReturnType<typeof useCmi5Exit>; courseId: string }) {
  const { t } = useI18n();
  return cmi5.active ? (
    <button
      type="button"
      onClick={() => void cmi5.exit()}
      disabled={cmi5.busy}
      title={t("launch.fromLms")}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-teal-500 px-3 text-sm font-medium text-course-on-accent hover:bg-teal-600 hover:text-white disabled:opacity-60"
    >
      <Icon name="leave" className="size-4" />
      <span className="max-sm:sr-only">{cmi5.busy ? t("launch.exiting") : t("launch.exit")}</span>
    </button>
  ) : (
    <Link
      href={`/courses/${courseId}`}
      aria-label={t("learn.room.leave")}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-course-soft px-3 text-sm font-medium hover:bg-course-soft-hover"
    >
      <Icon name="leave" className="size-4" />
      <span className="max-sm:sr-only">{t("learn.room.leave")}</span>
    </Link>
  );
}

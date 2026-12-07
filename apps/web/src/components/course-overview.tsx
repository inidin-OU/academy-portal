"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CoverDialog } from "@/components/author/cover-dialog";
import { useDialog } from "@/components/form-dialog";
import { VideoContent, type CourseDetail, type VideoDetail } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { CourseCover } from "./course-cover";
import { audienceOf } from "./course-access";
import { AiBadge } from "./ai-badge";
import { CoverCreditLine } from "./cover-picker";
import { HlsVideo } from "./hls-video";
import { CourseRatingsPanel } from "./rating";
import { Badge, Button, Card } from "./ui";

/** The course's videos that are ready to play, for choosing a preview. */
function readyVideos(course: CourseDetail) {
  return course.modules.flatMap((m) =>
    m.learningObjects.flatMap((lo) => {
      if (lo.type !== "video") return [];
      const parsed = VideoContent.safeParse(lo.content);
      return parsed.success && parsed.data.videoAssetId ? [{ id: parsed.data.videoAssetId, title: lo.title }] : [];
    }),
  );
}

/** Course editor → Overview: cover image and preview video, the course at a glance, and what's left to do. */
export function CourseOverview({
  course,
  onChange,
  onTab,
}: {
  course: CourseDetail;
  onChange: (c: CourseDetail) => void;
  onTab: (tab: "settings" | "content") => void;
}) {
  const { session } = useAuth();
  const { t, number, date } = useI18n();
  const coverDialog = useDialog();
  const [video, setVideo] = useState<VideoDetail | null>(null);
  const token = session?.token;
  useEffect(() => {
    setVideo(null);
    if (token && course.previewVideoId)
      api.getVideo(token, course.previewVideoId).then(
        (r) => setVideo(r.video),
        () => {},
      );
  }, [token, course.previewVideoId]);
  if (!session) return null;
  const videos = readyVideos(course);
  const preview = videos.find((v) => v.id === course.previewVideoId);
  const lessons = course.modules.reduce((n, m) => n + m.learningObjects.length, 0);
  const minutes = Math.round(
    course.modules.reduce((n, m) => n + m.learningObjects.reduce((k, lo) => k + lo.durationSeconds, 0), 0) / 60,
  );
  const price =
    course.priceCents === null
      ? t("author.access.free")
      : number(course.priceCents / 100, { style: "currency", currency: course.currency.toUpperCase() });

  const steps: { done: boolean; label: string; action?: ReactNode }[] = [
    {
      done: lessons > 0,
      label: t("author.overview.steps.content"),
      action: <StepLink onClick={() => onTab("content")}>{t("author.overview.steps.toContent")}</StepLink>,
    },
    { done: course.coverUrl !== null, label: t("author.overview.steps.cover") },
    { done: course.status === "published", label: t("author.overview.steps.publish") },
    {
      done: course.listedPublicly,
      label: t("author.overview.steps.catalog"),
      action: <StepLink onClick={() => onTab("settings")}>{t("author.overview.steps.toSettings")}</StepLink>,
    },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card className="min-w-0 space-y-4 overflow-hidden p-0 sm:p-0">
        {preview && video?.playbackUrl ? (
          <HlsVideo
            key={preview.id}
            playbackUrl={video.playbackUrl}
            posterUrl={course.coverUrl ?? video.thumbnailUrl}
            label={preview.title}
            className="aspect-video"
          />
        ) : (
          <CourseCover coverUrl={course.coverUrl} className="h-56 sm:h-72" />
        )}
        <div className="space-y-3 px-5 pb-5">
          {preview && video?.playbackUrl && <AiBadge provider={video.aiProvider} />}
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-brand-600">{t("author.overview.mediaTitle")}</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                {course.coverUrl ? t("author.overview.coverSet") : t("author.overview.coverNone")} ·{" "}
                {preview ? t("author.overview.previewIs", { title: preview.title }) : t("author.overview.previewNone")}
              </p>
            </div>
            <Button variant="secondary" onClick={() => coverDialog.show()} data-testid="change-cover">
              {t("author.overview.changeCover")}
            </Button>
          </div>
          <CoverCreditLine credit={course.coverCredit} />
          {coverDialog.open && (
            <CoverDialog
              token={session.token}
              course={course}
              videos={videos}
              onChange={onChange}
              onClose={coverDialog.hide}
            />
          )}
        </div>
      </Card>

      <div className="min-w-0 space-y-6">
        <Card className="space-y-3">
          <h2 className="font-semibold text-brand-600">{t("author.overview.facts")}</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-slate-500">{t("author.overview.status")}</dt>
            <dd>
              <Badge tone={course.status === "published" ? "green" : "amber"}>
                {t(`common.status.${course.status}`)}
              </Badge>
              {course.publishedAt && <span className="ml-2 text-xs text-slate-500">{date(course.publishedAt)}</span>}
            </dd>
            <dt className="text-slate-500">{t("author.overview.sections")}</dt>
            <dd className="tabular-nums">{course.modules.length}</dd>
            <dt className="text-slate-500">{t("author.overview.lessons")}</dt>
            <dd className="tabular-nums">{lessons}</dd>
            <dt className="text-slate-500">{t("author.overview.duration")}</dt>
            <dd className="tabular-nums">{t("common.minutes", { count: minutes })}</dd>
            <dt className="text-slate-500">{t("author.overview.access")}</dt>
            <dd>{t(`author.access.audience.${audienceOf(course)}`)}</dd>
            <dt className="text-slate-500">{t("author.overview.catalog")}</dt>
            <dd>{course.listedPublicly ? t("author.overview.listed", { price }) : t("author.overview.notListed")}</dd>
          </dl>
        </Card>
        <Card className="space-y-3">
          <h2 className="font-semibold text-brand-600">{t("author.overview.nextSteps")}</h2>
          <ul className="space-y-2.5 text-sm">
            {steps.map((s) => (
              <li key={s.label} className="flex items-start gap-3">
                <span
                  aria-hidden
                  className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[11px] ${s.done ? "bg-teal-500 text-white" : "border border-slate-300"}`}
                >
                  {s.done ? "✓" : ""}
                </span>
                <span className={`min-w-0 flex-1 ${s.done ? "text-slate-400 line-through" : ""}`}>{s.label}</span>
                {!s.done && s.action}
              </li>
            ))}
          </ul>
        </Card>
        {course.status !== "draft" && <CourseRatingsPanel courseId={course.id} />}
      </div>
    </div>
  );
}

function StepLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 text-xs font-semibold text-teal-600 hover:underline">
      {children}
    </button>
  );
}

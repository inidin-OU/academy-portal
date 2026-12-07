"use client";

import Link from "next/link";
import type { MentoringWorkspaceSummary } from "@academy/contracts";
import { useI18n, type I18n } from "@/lib/i18n";
import { Button, Card } from "@/components/ui";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/live-room/shell";
import { ProgressBar } from "./plan";

/** A workspace's name: its own title, or the two people. */
export const workspaceTitle = (w: MentoringWorkspaceSummary, t: I18n["t"]) =>
  w.title || t("mentoring.workspace.titleFallback", { mentor: w.mentor.name, mentee: w.mentee.name });

/** The two people of a workspace, the viewer's counterpart in front. */
export function Pair({ workspace: w, size = "md" }: { workspace: MentoringWorkspaceSummary; size?: "sm" | "md" }) {
  const [front, back] = w.role === "mentor" ? [w.mentee, w.mentor] : [w.mentor, w.mentee];
  return (
    <span className="flex shrink-0 items-center">
      <Avatar name={front.name} url={front.avatarUrl} size={size} className="ring-2 ring-white" />
      <Avatar name={back.name} url={back.avatarUrl} size={size} className="-ml-3 ring-2 ring-white" />
    </span>
  );
}

/** "My mentorings": one card per workspace, active ones first. */
export function WorkspaceList({
  workspaces,
  onFind,
}: {
  workspaces: MentoringWorkspaceSummary[] | null;
  onFind: () => void;
}) {
  const { t, dateTime } = useI18n();
  if (workspaces === null) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  if (workspaces.length === 0)
    return (
      <Card className="space-y-3">
        <p className="text-sm text-slate-500">{t("mentoring.list.empty")}</p>
        <Button variant="secondary" onClick={onFind}>
          {t("mentoring.tabs.find")}
        </Button>
      </Card>
    );
  return (
    <div className="space-y-4">
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="mentoring-workspaces">
        {workspaces.map((w) => {
          const other = w.role === "mentor" ? w.mentee : w.mentor;
          return (
            <li key={w.id}>
              <Link
                href={`/mentoring/${w.id}`}
                className={`flex h-full flex-col gap-3 rounded-xl border border-[#e1e8f3] bg-white p-4 text-[#142c50] transition hover:border-teal-500 ${w.status === "archived" ? "opacity-70" : ""}`}
              >
                <span className="flex items-center gap-2">
                  <Pair workspace={w} />
                  <span className="grow" />
                  {w.unread > 0 && (
                    <span className="rounded-full bg-teal-500 px-2 py-0.5 text-xs font-semibold text-[#06211f]">
                      {t("mentoring.list.unread", { count: w.unread })}
                    </span>
                  )}
                  {w.status === "archived" ? (
                    <span className="rounded-full bg-[#eef3fa] px-2 py-0.5 text-xs text-[#3d4f6b]">
                      {t("mentoring.workspace.archived")}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#eef3fa] px-2 py-0.5 text-xs text-[#3d4f6b]">
                      <Icon name="lock" className="size-3" />
                      {t("mentoring.list.private")}
                    </span>
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold">{workspaceTitle(w, t)}</span>
                  <span className="block text-sm text-[#5b6b84]">
                    {w.role === "mentor"
                      ? t("mentoring.list.mentee", { name: other.name })
                      : t("mentoring.list.mentor", { name: other.name })}
                  </span>
                </span>
                {w.progress !== null && (
                  <span className="block space-y-1">
                    <ProgressBar value={w.progress} label={t("mentoring.list.progress", { progress: w.progress })} />
                    <span className="block text-xs text-[#5b6b84]">
                      {t("mentoring.list.progress", { progress: w.progress })}
                    </span>
                  </span>
                )}
                <span className="mt-auto flex flex-wrap items-center justify-between gap-2 text-xs text-[#5b6b84]">
                  <span className="inline-flex items-center gap-1">
                    <Icon name="calendar" className="size-3.5" />
                    {w.nextSession
                      ? t("mentoring.list.next", { time: dateTime(w.nextSession.startsAt) })
                      : t("mentoring.list.noNext")}
                  </span>
                  <span>{t("mentoring.list.held", { count: w.sessionsHeld })}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="flex items-start gap-2 text-sm text-slate-500">
        <Icon name="info" className="mt-0.5 size-4 shrink-0" />
        {t("mentoring.list.info")}
      </p>
    </div>
  );
}

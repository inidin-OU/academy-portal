"use client";
/**
 * The white card every area of a mentoring workspace sits in, and the next-appointment card that shows both in the
 * side column and on the overview. Its own part because the page and its overview both use them.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import type { MentoringWorkspace } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui";
import { Icon } from "@/components/live-room/shell";
import { useRange } from "@/components/mentoring/sessions";

/** A white card of the workspace (the live room's look). */
export function Panel({
  title,
  children,
  className = "",
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-xl border border-[#e1e8f3] bg-white p-4 ${className}`}>
      {title && <h2 className="mb-3 text-sm font-semibold">{title}</h2>}
      {children}
    </section>
  );
}

/** The next appointment, with how long until it starts. */
export function NextSession({ workspace: w, onPlan }: { workspace: MentoringWorkspace; onPlan: () => void }) {
  const { t, relative } = useI18n();
  const range = useRange();
  const n = w.nextSession;
  return (
    <Panel title={t("mentoring.workspace.nextTitle")}>
      {n ? (
        <div className="space-y-2">
          <p className="text-sm font-medium">{range(n.startsAt, n.endsAt)}</p>
          <p className="text-sm break-words text-[#5b6b84]">{n.topic}</p>
          <p className="text-xs text-teal-700">{t("mentoring.workspace.startsIn", { when: relative(n.startsAt) })}</p>
          <Link
            href={`/live/${n.liveSessionId}`}
            className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-teal-500 px-3 text-sm font-semibold text-[#06211f] hover:bg-teal-600 hover:text-white"
          >
            <Icon name="video" className="size-4" />
            {t("mentoring.join")}
          </Link>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-[#5b6b84]">{t("mentoring.workspace.noNext")}</p>
          {w.status === "active" && (
            <Button variant="secondary" onClick={onPlan}>
              {t("mentoring.workspace.planNext")}
            </Button>
          )}
        </div>
      )}
    </Panel>
  );
}

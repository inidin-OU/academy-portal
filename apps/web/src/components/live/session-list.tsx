"use client";

import Link from "next/link";
import { useState } from "react";
import type { LiveSession } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Badge, Card } from "@/components/ui";
import { VisibilityBadge } from "@/components/live-events";
import { ListToolbar, ShowMore, matches } from "@/components/summary-list";

/** How many sessions a part shows at first, and how many more each "Show more" adds. */
const STEP = 20;

function SessionRow({ s }: { s: LiveSession }) {
  const { t, dateTime } = useI18n();
  return (
    // Planned (and called off) sessions open their details; from there one starts or joins.
    <Link
      href={s.status === "scheduled" || s.status === "cancelled" ? `/live/${s.id}/details` : `/live/${s.id}`}
      className="block"
    >
      <Card className="flex items-center justify-between gap-4 transition hover:border-brand-500">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {s.status === "live" && (
              <span className="size-2 shrink-0 animate-pulse rounded-full bg-red-500" aria-hidden />
            )}
            <h3 className="break-words font-medium">{s.title}</h3>
            {s.series && <Badge>{t("live.series.part", { index: s.series.index, count: s.series.count })}</Badge>}
            <VisibilityBadge visibility={s.visibility} />
            {s.registered && <Badge tone="green">{t("live.registered")}</Badge>}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {s.status === "ended" && s.endedAt
              ? t("live.endedAt", { when: dateTime(s.endedAt) })
              : dateTime(s.scheduledStart)}{" "}
            · {t("live.hostedBy", { name: s.hostName })}
          </p>
        </div>
        <Badge tone={s.status === "live" ? "amber" : s.status === "scheduled" ? "brand" : "slate"}>
          {t(`live.status.${s.status}`)}
        </Badge>
      </Card>
    </Link>
  );
}

/**
 * One part of the live page (upcoming, past, cancelled): a search on the title above, the first
 * sessions, and "Show more" for the rest, so a long past doesn't fill the page. The page gives each
 * part its own `key`, so another part starts again at its first sessions and without the search.
 */
export function SessionList({ items, empty }: { items: LiveSession[]; empty: string }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(STEP);
  const found = items.filter((s) => matches(query, s.title, s.hostName));
  return (
    <div className="space-y-3">
      {items.length > 0 && (
        <ListToolbar
          search={query}
          onSearch={(q) => {
            setQuery(q);
            setLimit(STEP);
          }}
          searchLabel={t("live.searchTitle")}
          count={items.length}
          shown={found.length}
        />
      )}
      {items.length === 0 && <p className="text-sm text-slate-500">{empty}</p>}
      {items.length > 0 && found.length === 0 && <p className="text-sm text-slate-500">{t("live.parts.none")}</p>}
      {found.slice(0, limit).map((s) => (
        <SessionRow key={s.id} s={s} />
      ))}
      <ShowMore shown={Math.min(limit, found.length)} total={found.length} onMore={() => setLimit((n) => n + STEP)} />
    </div>
  );
}

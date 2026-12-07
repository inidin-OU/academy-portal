"use client";

import Link from "next/link";
import { useState } from "react";
import { topics } from "@academy/contracts";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { ShowMoreButton, useShowMore } from "./show-more";
import { Card } from "./ui";

interface ActivityItem {
  id: string;
  type: string;
  time: string;
  text: string;
  params?: Record<string, string>;
  link?: string;
}

/** Live tenant activity, fed by the event bus → activity consumer → real-time gateway. */
export function ActivityFeed({ tenantId, onItem }: { tenantId: string; onItem?: (item: ActivityItem) => void }) {
  const { t, maybe, time } = useI18n();
  const [items, setItems] = useState<ActivityItem[]>([]);
  const label = (i: ActivityItem) => {
    const params = {
      ...i.params,
      ...(i.params?.role ? { role: maybe(`home.activity.roles.${i.params.role}`) ?? i.params.role } : {}),
    };
    return maybe(`home.activity.${i.type}`, params) ?? i.text;
  };
  // Five at a time (no waterfall pages); it keeps the last 20.
  const capped = useShowMore(items);
  useTopic(topics.activity(tenantId), (data) => {
    const item = data as ActivityItem;
    setItems((cur) => (cur.some((i) => i.id === item.id) ? cur : [item, ...cur].slice(0, 20)));
    onItem?.(item);
  });

  return (
    <Card>
      <h2 className="text-sm font-semibold">{t("home.activity.title")}</h2>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{t("home.activity.empty")}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {capped.shown.map((i) => (
            <li key={i.id} className="text-sm">
              {i.link ? (
                <Link href={i.link} className="text-brand-600 hover:underline">
                  {label(i)}
                </Link>
              ) : (
                label(i)
              )}
              <time className="block text-xs text-slate-500" dateTime={i.time}>
                {time(i.time)}
              </time>
            </li>
          ))}
        </ul>
      )}
      {capped.hidden > 0 && (
        <div className="mt-3">
          <ShowMoreButton hidden={capped.hidden} onClick={capped.more} testId="activity-more" />
        </div>
      )}
    </Card>
  );
}

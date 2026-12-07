"use client";

/** An area's topics and a topic's card. */
import { Avatar } from "@/components/avatar";
import { FormDialog } from "@/components/form-dialog";
import { Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { CommunityArea, CommunityTopicSummary } from "@academy/contracts";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { postable, type View } from "./board-view";
import { Dot, glyph, ICONS, useRun } from "./common";
import { NewTopic } from "./compose";

/** The topics' heading: the area or the search, whether one is muted there, how many topics, and a new one. */
function TopicsHead({
  area,
  title,
  shown,
  newTopic,
}: {
  area: CommunityArea | null;
  title: string;
  shown: CommunityTopicSummary[] | null;
  newTopic: ReactNode;
}) {
  const { t, number, date } = useI18n();
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 px-1">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
          {area && <Dot id={area.id} className="size-2.5" />}
          {title}
        </h2>
        {area?.mutedUntil && (
          <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">
            {t("community.muted", { date: date(area.mutedUntil) })}
          </p>
        )}
      </div>
      <div className="flex items-center gap-3">
        {shown && (
          <span className="rounded-full bg-white px-3 py-1 text-sm font-semibold text-brand-600 shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-800">
            {t("community.topicsCount", { count: shown.length, n: number(shown.length) })}
          </span>
        )}
        {newTopic}
      </div>
    </div>
  );
}

/** What an area is about, and who is active in it. */
function AreaInfo({
  area,
  active,
}: {
  area: CommunityArea | null;
  active: { author: CommunityTopicSummary["author"]; count: number }[];
}) {
  const { t, number } = useI18n();
  return (
    <>
      {area && (
        <div className="space-y-2 px-1">
          <h3 className="text-lg font-semibold text-brand-600 dark:text-slate-100">{t("community.about")}</h3>
          {area.description && (
            <p className="whitespace-pre-line text-sm text-slate-600 dark:text-slate-400">{area.description}</p>
          )}
          <p className="text-xs text-slate-500">{t(`community.audience.${area.kind}`)}</p>
          {area.moderatorsPost && <p className="text-xs text-slate-500">{t("community.moderatorsPostHint")}</p>}
          {area.questions && <p className="text-xs text-slate-500">{t("community.questionsHint")}</p>}
        </div>
      )}
      {active.length > 0 && (
        <div className="space-y-3 px-1">
          <h3 className="text-lg font-semibold text-brand-600 dark:text-slate-100">{t("community.activeHere")}</h3>
          <ul className="space-y-2.5">
            {active.map(({ author, count }) => (
              <li key={author.id ?? author.name} className="flex items-center gap-3 text-sm">
                <Avatar name={author.name} url={author.avatarUrl} size="sm" />
                <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-300">{author.name}</span>
                <span
                  className="text-xs font-semibold text-brand-600 dark:text-slate-300"
                  title={t("community.topicsCount", { count, n: number(count) })}
                >
                  {number(count)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** No topic to show: none at all, none found, or none in this view. */
function NoTopics({ query, view }: { query: string; view: View }) {
  const { t } = useI18n();
  return (
    <div className="rounded-2xl bg-white/80 p-8 text-center shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-900/80 dark:ring-slate-800">
      <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-slate-800 dark:text-slate-300">
        {glyph(ICONS.answers, "size-6")}
      </span>
      <p className="mt-3 text-sm text-slate-500">
        {t(query ? "community.noResults" : view === "latest" ? "community.empty" : "community.emptyView")}
      </p>
    </div>
  );
}

export function Topics({
  token,
  area,
  areas,
  query,
  view,
  onOpen,
  onChanged,
}: {
  token: string;
  area: CommunityArea | null;
  areas: CommunityArea[];
  query: string;
  view: View;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const { run, busy, error } = useRun();
  const [topics, setTopics] = useState<CommunityTopicSummary[] | null>(null),
    [more, setMore] = useState(false),
    [writing, setWriting] = useState(false);
  const load = useCallback(
    async (before?: string) => {
      const r = await api.community.topics(token, { area: area?.id, q: query || undefined, before });
      setTopics((old) => (before ? [...(old ?? []), ...r.topics] : r.topics));
      setMore(r.topics.length === 50);
    },
    [token, area?.id, query],
  );
  useEffect(() => {
    void run(() => load());
    const timer = setInterval(() => void load().catch(() => {}), 30_000);
    return () => clearInterval(timer);
  }, [load, run]);
  // The views sort and filter what is loaded; the server sends the latest activity first.
  const shown = useMemo(
    () =>
      !topics
        ? null
        : view === "popular"
          ? [...topics].sort((a, b) => b.posts + b.likes - (a.posts + a.likes))
          : view === "unanswered"
            ? topics.filter((x) => x.posts <= 1)
            : view === "unread"
              ? topics.filter((x) => x.unread)
              : topics,
    [topics, view],
  );
  // Who wrote the topics shown, most first: the faces of the area.
  const active = useMemo(() => {
    const by = new Map<string, { author: CommunityTopicSummary["author"]; count: number }>();
    for (const x of topics ?? []) {
      const key = x.author.id ?? x.author.name,
        seen = by.get(key);
      by.set(key, { author: x.author, count: (seen?.count ?? 0) + 1 });
    }
    return [...by.values()].sort((a, b) => b.count - a.count).slice(0, 8);
  }, [topics]);
  const targets = area ? postable([area]) : postable(areas);
  const areaOf = (id: string) => areas.find((a) => a.id === id);
  const title = query ? t("community.results", { query }) : (area?.title ?? t("community.everything"));
  const newTopic = (className: string) =>
    targets.length > 0 &&
    !writing && (
      <button
        type="button"
        onClick={() => setWriting(true)}
        className={`items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-brand-600/20 transition hover:bg-brand-700 ${className}`}
      >
        {glyph(ICONS.plus)}
        {t("community.newTopic")}
      </button>
    );
  return (
    <div className="grid items-start gap-6 @3xl:grid-cols-[minmax(0,1fr)_230px]">
      <section className="min-w-0 space-y-4" aria-label={title}>
        <TopicsHead area={area} title={title} shown={shown} newTopic={newTopic("flex @3xl:hidden")} />
        <ErrorText error={error} />
        {/* A new topic is written in a window. */}
        {writing && (
          <FormDialog open onClose={() => setWriting(false)} size="lg" title={t("community.newTopic")}>
            <NewTopic
              token={token}
              areas={targets}
              initial={area?.id ?? targets[0]!.id}
              onCancel={() => setWriting(false)}
              onCreated={(id) => {
                setWriting(false);
                onChanged();
                onOpen(id);
              }}
            />
          </FormDialog>
        )}
        {!shown && !error && <p className="px-1 text-sm text-slate-500">{t("common.loading")}</p>}
        {shown && shown.length === 0 && <NoTopics query={query} view={view} />}
        {shown && shown.length > 0 && (
          <ul className="space-y-4">
            {shown.map((x) => (
              <TopicCard
                key={x.id}
                topic={x}
                area={area ? null : (areaOf(x.areaId) ?? null)}
                onOpen={() => onOpen(x.id)}
              />
            ))}
          </ul>
        )}
        {more && topics && (
          <div className="text-center">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void run(() => load(topics[topics.length - 1]!.lastPostAt))}
            >
              {t("community.loadMore")}
            </Button>
          </div>
        )}
      </section>
      <aside className="min-w-0 space-y-6">
        {newTopic("hidden w-full @3xl:flex")}
        <AreaInfo area={area} active={active} />
      </aside>
    </div>
  );
}

/** A topic in the list: who opened it, when, its start, and how much it was liked and answered. */
function TopicCard({
  topic: x,
  area,
  onOpen,
}: {
  topic: CommunityTopicSummary;
  area: CommunityArea | null;
  onOpen: () => void;
}) {
  const { t, number, relative } = useI18n();
  // Older posts are Markdown: their marks don't belong in a preview.
  const excerpt = x.excerpt
    ?.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_>`~|]/g, "")
    .trim();
  const answers = Math.max(0, x.posts - 1);
  const compact = (n: number) => number(n, { notation: "compact" });
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="group block w-full rounded-2xl bg-white p-5 text-left shadow-sm ring-1 ring-slate-200/70 transition hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:outline-none sm:p-6 dark:bg-slate-900 dark:ring-slate-800"
      >
        <span className="flex items-center gap-3">
          <Avatar name={x.author.name} url={x.author.avatarUrl} size="md" />
          <span className="min-w-0 flex-1 text-sm text-slate-500 dark:text-slate-400">
            <span className="block truncate">
              {t("community.postedBy", { name: x.author.name })}
              {x.author.organisation ? ` · ${x.author.organisation}` : ""}
            </span>
            {x.author.moderator && (
              <span className="mt-0.5 inline-block rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-600 dark:bg-slate-800 dark:text-slate-300">
                {t("community.team")}
              </span>
            )}
          </span>
          <time dateTime={x.createdAt} className="shrink-0 text-sm text-slate-400">
            {relative(x.createdAt)}
          </time>
        </span>
        <span className="mt-4 flex items-start gap-2 text-base font-semibold break-words text-slate-900 sm:text-lg dark:text-white">
          {x.unread && (
            <span
              className="mt-2 size-2 shrink-0 rounded-full bg-teal-500"
              role="img"
              aria-label={t("community.unread")}
            />
          )}
          {x.title}
        </span>
        {excerpt && (
          <span className="mt-2 block text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            <span className="line-clamp-2">{excerpt}</span>
            <span className="mt-1 inline-block font-medium text-brand-600 underline underline-offset-2 dark:text-slate-300">
              {t("community.readMore")}
            </span>
          </span>
        )}
        <span className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <span
            className={`flex items-center gap-1.5 font-semibold ${x.likes ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400"}`}
            title={t("community.likes", { count: x.likes })}
          >
            {glyph(ICONS.like)}
            <span aria-hidden>{compact(x.likes)}</span>
            <span className="sr-only">{t("community.likes", { count: x.likes })}</span>
          </span>
          <span
            className={`flex items-center gap-1.5 font-semibold ${answers ? "text-brand-600 dark:text-slate-200" : "text-slate-400"}`}
            title={t("community.answersCount", { count: answers })}
          >
            {glyph(ICONS.answers)}
            <span aria-hidden>{compact(answers)}</span>
            <span className="sr-only">{t("community.answersCount", { count: answers })}</span>
          </span>
          <StatusPills topic={x} />
          {area && (
            <span className="flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <Dot id={area.id} />
              {area.title}
            </span>
          )}
          {answers > 0 && (
            <span className="ml-auto text-xs text-slate-400">
              {t("community.lastAnswer", { when: relative(x.lastPostAt) })}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

/** Pinned, solved, closed: small coloured marks on a topic. */
export function StatusPills({ topic: x }: { topic: Pick<CommunityTopicSummary, "pinned" | "solved" | "closed"> }) {
  const { t } = useI18n();
  const pill = (tone: string, icon: ReactNode, label: string) => (
    <span className={`flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}>
      {glyph(icon, "size-3.5")}
      {label}
    </span>
  );
  return (
    <>
      {x.pinned &&
        pill("bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300", ICONS.pin, t("community.pinned"))}
      {x.solved &&
        pill(
          "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
          ICONS.solved,
          t("community.solved"),
        )}
      {x.closed &&
        pill("bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300", ICONS.closed, t("community.closed"))}
    </>
  );
}

/** Unsent text stays in the browser (per place), so a closed tab or a failed send doesn't lose it. */

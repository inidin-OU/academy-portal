"use client";

/** The community board and an area's panel. */
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { CommunityArea, CommunityAreaKind, CommunityBoard } from "@academy/contracts";
import { useCallback, useEffect, useState } from "react";
import { Dot, glyph, ICONS, KINDS, TranslateTo, usePlace, useRun } from "./common";
import { Manage, Reports } from "./manage";
import { TopicView } from "./topic-view";
import { Topics } from "./topics";
import { type View } from "./board-view";
export { type View, postable } from "./board-view";

const VIEWS: View[] = ["latest", "popular", "unanswered", "unread"];

/** Where on the board one is (the trail back to all areas), how many areas, and how much is unread. */
function BoardTrail({
  crumbs,
  areas,
  unread,
  onAll,
}: {
  crumbs: string[];
  areas: number;
  unread: number;
  onAll: () => void;
}) {
  const { t, number } = useI18n();
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-1">
      <nav aria-label={t("community.where")} className="min-w-0 text-sm text-slate-500 dark:text-slate-400">
        <ol className="flex flex-wrap items-center gap-1">
          {crumbs.map((c, i) => (
            <li key={i} className="flex min-w-0 items-center gap-1">
              {i > 0 && <span aria-hidden>/</span>}
              {i === crumbs.length - 1 ? (
                <span className="truncate font-semibold text-slate-900 dark:text-white" aria-current="page">
                  {c}
                </span>
              ) : i === 0 ? (
                <button type="button" className="hover:text-brand-600" onClick={onAll}>
                  {c}
                </button>
              ) : (
                <span>{c}</span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <p className="flex items-center gap-5 text-sm">
        <span className="flex items-center gap-2 font-medium text-emerald-600 dark:text-emerald-400">
          <span className="size-2.5 rounded-full bg-emerald-500" aria-hidden />
          {t("community.areasCount", { count: areas })}
        </span>
        {unread > 0 && (
          <span className="font-semibold text-slate-900 dark:text-white">
            {t("community.unreadCount", { count: unread, n: number(unread) })}
          </span>
        )}
      </p>
    </div>
  );
}

/** The whole board: the areas this person may see, grouped by audience (ADR 0082). */
export function CommunityBoardView({ token }: { token: string }) {
  const { t, number } = useI18n();
  const { run, busy, error } = useRun();
  const [board, setBoard] = useState<CommunityBoard | null>(null),
    [refresh, setRefresh] = useState(0);
  const [place, go] = usePlace();
  const [search, setSearch] = useState(""),
    [query, setQuery] = useState(""),
    [view, setView] = useState<View>("latest");
  const [folded, setFolded] = useState<CommunityAreaKind[]>([]);
  useEffect(() => {
    void run(async () => setBoard(await api.community.board(token)));
  }, [token, run, refresh]);
  const reload = useCallback(() => setRefresh((n) => n + 1), []);
  if (!board)
    return (
      <>
        <ErrorText error={error} />
        {!error && <p>{t("common.loading")}</p>}
      </>
    );
  const area = board.areas.find((a) => a.id === place.area) ?? null;
  const unread = board.areas.reduce((n, a) => n + a.unread, 0);
  const listing = !place.topic && !place.reports;
  const openArea = (id: string | null) => {
    setQuery("");
    setSearch("");
    go({ area: id, topic: null, reports: false });
  };
  // The page's title already says "Exchange": the trail starts at all areas.
  const crumbs = [t("community.everything"), ...(area ? [t(`community.groups.${area.kind}`), area.title] : [])];
  return (
    <TranslateTo.Provider value={board.translate}>
      {/* The colours come from the page behind it (blue into the menu point's colour); the board adds no frame of its own. */}
      <div className="@container">
        <BoardTrail crumbs={crumbs} areas={board.areas.length} unread={unread} onAll={() => openArea(null)} />
        <div className="grid items-start gap-6 @4xl:grid-cols-[250px_minmax(0,1fr)]">
          <aside className="min-w-0 space-y-4" aria-label={t("community.areas")}>
            <div className="flex flex-col gap-4 rounded-2xl bg-white/80 p-4 shadow-sm @4xl:gap-6 ring-1 ring-slate-200/70 backdrop-blur dark:bg-slate-900/80 dark:ring-slate-800">
              <form
                role="search"
                className="relative"
                onSubmit={(e) => {
                  e.preventDefault();
                  setQuery(search.trim());
                  go({ topic: null, reports: false });
                }}
              >
                <input
                  type="search"
                  aria-label={t("community.search")}
                  placeholder={t("community.search")}
                  value={search}
                  maxLength={200}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-full border border-brand-200 bg-white py-2.5 pr-11 pl-5 text-sm placeholder:text-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:focus:ring-slate-800"
                />
                <button
                  type="submit"
                  className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-brand-600 hover:bg-brand-50 dark:text-slate-300 dark:hover:bg-slate-800"
                  aria-label={t("community.search")}
                >
                  {glyph(ICONS.search, "size-5")}
                </button>
              </form>
              {/* On a narrow screen the views and the areas are rows of chips, so the topics come first and no area is out of sight. */}
              <ul
                className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] @4xl:mx-0 @4xl:block @4xl:space-y-1 @4xl:overflow-visible @4xl:px-0 @4xl:pb-0"
                aria-label={t("community.show")}
              >
                {VIEWS.map((v) => {
                  const on = listing && view === v;
                  return (
                    <li key={v}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => {
                          setView(v);
                          go({ topic: null, reports: false });
                        }}
                        className={`flex shrink-0 items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium whitespace-nowrap transition @4xl:w-full ${on ? "bg-brand-600 text-white shadow-lg shadow-brand-600/20" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}
                      >
                        {glyph(ICONS[v])}
                        {t(`community.view.${v}`)}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <ul
                className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] @4xl:hidden"
                aria-label={t("community.areas")}
              >
                {[null, ...board.areas].map((a) => {
                  const on = listing && (a ? a.id === place.area : !area);
                  return (
                    <li key={a?.id ?? "all"}>
                      <button
                        type="button"
                        aria-current={on ? "page" : undefined}
                        onClick={() => openArea(a?.id ?? null)}
                        className={`flex shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-sm whitespace-nowrap ring-1 ${on ? "bg-white font-semibold text-slate-900 shadow-sm ring-slate-300 dark:bg-slate-800 dark:text-white dark:ring-slate-600" : "bg-slate-50 text-slate-600 ring-slate-200 hover:bg-white dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700"}`}
                      >
                        {a ? <Dot id={a.id} /> : glyph(ICONS.all, "size-3.5")}
                        {a?.title ?? t("community.everything")}
                        {a && a.unread > 0 && (
                          <span className="rounded-full bg-brand-600 px-1.5 text-xs font-semibold text-white">
                            {a.unread}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
                {board.reports > 0 && (
                  <li>
                    <button
                      type="button"
                      onClick={() => go({ topic: null, reports: true })}
                      className="flex shrink-0 items-center gap-2 rounded-full bg-amber-50 px-3.5 py-1.5 text-sm font-medium whitespace-nowrap text-amber-700 ring-1 ring-amber-200 dark:bg-slate-900 dark:text-amber-300 dark:ring-slate-700"
                    >
                      {glyph(ICONS.flag, "size-3.5")}
                      {t("community.reports", { count: board.reports })}
                    </button>
                  </li>
                )}
              </ul>
              <nav className="hidden space-y-5 @4xl:block" aria-label={t("community.areas")}>
                <button
                  type="button"
                  aria-current={listing && !area ? "page" : undefined}
                  onClick={() => openArea(null)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm ${listing && !area ? "bg-white font-semibold text-slate-900 shadow-sm ring-1 ring-slate-200 dark:bg-slate-800 dark:text-white dark:ring-slate-700" : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60"}`}
                >
                  <span className="grid size-6 place-items-center rounded-lg bg-slate-100 text-slate-500 dark:bg-slate-800">
                    {glyph(ICONS.all, "size-3.5")}
                  </span>
                  {t("community.everything")}
                </button>
                {KINDS.map((kind) => {
                  const areas = board.areas.filter((a) => a.kind === kind);
                  if (!areas.length) return null;
                  const open = !folded.includes(kind);
                  return (
                    <div key={kind}>
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setFolded((f) => (open ? [...f, kind] : f.filter((k) => k !== kind)))}
                        className="flex w-full items-center gap-2 px-1 text-left text-base font-semibold text-brand-600 dark:text-slate-100"
                      >
                        <span className="min-w-0">
                          {t(`community.groups.${kind}`)}{" "}
                          <span className="font-normal text-slate-400">({areas.length})</span>
                        </span>
                        <span className={`transition-transform ${open ? "" : "rotate-180"}`}>
                          {glyph(ICONS.chevron)}
                        </span>
                      </button>
                      {open && (
                        <ul className="mt-2 space-y-1">
                          {areas.map((a) => {
                            const on = a.id === place.area;
                            return (
                              <li key={a.id}>
                                <button
                                  type="button"
                                  aria-current={on ? "page" : undefined}
                                  onClick={() => openArea(a.id)}
                                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm ${on ? "bg-white font-semibold text-slate-900 shadow-sm ring-1 ring-slate-200 dark:bg-slate-800 dark:text-white dark:ring-slate-700" : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60"} ${a.archived ? "opacity-60" : ""}`}
                                >
                                  <span className="grid size-6 place-items-center rounded-lg bg-slate-100 dark:bg-slate-800">
                                    <Dot id={a.id} />
                                  </span>
                                  <span className="min-w-0 flex-1 hyphens-auto break-words">{a.title}</span>
                                  {a.unread > 0 && (
                                    <span
                                      className="rounded-full bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white"
                                      aria-label={t("community.unreadCount", { count: a.unread, n: number(a.unread) })}
                                    >
                                      {a.unread}
                                    </span>
                                  )}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  );
                })}
                {!board.areas.length && <p className="px-3 text-sm text-slate-500">{t("community.noAreas")}</p>}
                {board.reports > 0 && (
                  <button
                    type="button"
                    onClick={() => go({ topic: null, reports: true })}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-slate-800 ${place.reports ? "bg-amber-50 dark:bg-slate-800" : ""}`}
                  >
                    {glyph(ICONS.flag)}
                    {t("community.reports", { count: board.reports })}
                  </button>
                )}
              </nav>
            </div>
            <Manage token={token} board={board} onChanged={reload} busy={busy} run={run} />
          </aside>
          <main className="@container min-w-0 space-y-4">
            <ErrorText error={error} />
            {place.reports ? (
              <Reports token={token} onDone={reload} onOpen={(topic, a) => go({ area: a, topic, reports: false })} />
            ) : place.topic ? (
              <TopicView
                key={place.topic}
                token={token}
                id={place.topic}
                onBack={() => {
                  go({ topic: null });
                  reload();
                }}
                onArea={(a) => go({ area: a, topic: null })}
              />
            ) : (
              <Topics
                key={(area?.id ?? "all") + ":" + query}
                token={token}
                area={area}
                areas={board.areas}
                query={query}
                view={view}
                onOpen={(id) => go({ topic: id })}
                onChanged={reload}
              />
            )}
          </main>
        </div>
      </div>
    </TranslateTo.Provider>
  );
}

/** One area alone, for its place elsewhere in the portal (a Creative Space class room). */
export function CommunityAreaPanel({ token, area }: { token: string; area: CommunityArea }) {
  const [topic, setTopic] = useState<string | null>(null);
  return (
    <div className="@container">
      {topic ? (
        <TopicView key={topic} token={token} id={topic} onBack={() => setTopic(null)} />
      ) : (
        <Topics
          token={token}
          area={area}
          areas={[area]}
          query=""
          view="latest"
          onOpen={setTopic}
          onChanged={() => {}}
        />
      )}
    </div>
  );
}

"use client";

/** A topic with its posts as threads. */
import { Avatar } from "@/components/avatar";
import { Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { CommunityPost, CommunityTopic } from "@academy/contracts";
import { type ReactNode, useEffect, useState } from "react";
import { Dot, glyph, ICONS, useRun } from "./common";
import { Composer } from "./compose";
import { PostCard } from "./post";
import { StatusPills } from "./topics";

interface Thread {
  post: CommunityPost;
  children: Thread[];
}
/** Answers hang under the post they answer; answers to the topic itself (or to a post not shown) stand on their own. */
function threads(posts: CommunityPost[]): { first: CommunityPost | null; roots: Thread[] } {
  const [first, ...rest] = posts;
  const byId = new Map<string, Thread>(rest.map((p) => [p.id, { post: p, children: [] }]));
  const roots: Thread[] = [];
  for (const p of rest) {
    const node = byId.get(p.id)!,
      parent = p.replyTo ? byId.get(p.replyTo.id) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return { first: first ?? null, roots };
}

export function TopicView({
  token,
  id,
  onBack,
  onArea,
}: {
  token: string;
  id: string;
  onBack: () => void;
  onArea?: (area: string) => void;
}) {
  const { t, relative } = useI18n();
  const { run, busy, error } = useRun();
  const [data, setData] = useState<CommunityTopic | null>(null),
    [replyTo, setReplyTo] = useState<string | null>(null);
  useEffect(() => {
    void run(async () => setData(await api.community.topic(token, id)));
    // New answers arrive every few seconds while the topic is open (no push in v1).
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void api.community.topic(token, id).then(setData, () => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [token, id, run]);
  if (!data)
    return (
      <>
        <Button variant="ghost" onClick={onBack}>
          ← {t("community.back")}
        </Button>
        <ErrorText error={error} />
        {!error && <p>{t("common.loading")}</p>}
      </>
    );
  const { topic, area, posts } = data,
    mod = area.canModerate;
  const own = !data.truncated && (posts[0]?.mine ?? false);
  const canAnswer = !area.archived && !area.mutedUntil && (!topic.closed || mod);
  const apply = (p: Promise<CommunityTopic>) => run(async () => setData(await p));
  const { first, roots } = threads(posts);
  const card = (p: CommunityPost, depth: number) => (
    <PostCard
      post={p}
      area={area}
      topicId={topic.id}
      topicOwn={own}
      busy={busy}
      token={token}
      depth={depth}
      canAnswer={canAnswer}
      onReply={() => setReplyTo(p.id)}
      apply={apply}
    />
  );
  const tree = (n: Thread, depth: number): ReactNode => (
    <li key={n.post.id} className="space-y-3">
      {card(n.post, depth)}
      {replyTo === n.post.id && (
        <div className="ml-4 sm:ml-8">
          <Composer
            token={token}
            area={area}
            topicId={topic.id}
            replyTo={n.post}
            onSent={(v) => {
              setData(v);
              setReplyTo(null);
            }}
            onCancel={() => setReplyTo(null)}
          />
        </div>
      )}
      {n.children.length > 0 && (
        <ol
          className={`space-y-3 border-l-2 border-slate-200 pl-3 dark:border-slate-700 ${depth < 4 ? "ml-4 sm:ml-8" : ""}`}
        >
          {n.children.map((c) => tree(c, depth + 1))}
        </ol>
      )}
    </li>
  );
  return (
    <article className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onBack}>
          ← {t("community.back")}
        </Button>
        {onArea && (
          <button
            type="button"
            className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-sm text-slate-600 shadow-sm ring-1 ring-slate-200/70 hover:text-brand-600 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800"
            onClick={() => onArea(area.id)}
          >
            <Dot id={area.id} />
            {area.title}
          </button>
        )}
      </div>
      <header className="space-y-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70 sm:p-6 dark:bg-slate-900 dark:ring-slate-800">
        <h2 className="text-2xl font-semibold tracking-tight break-words text-slate-900 sm:text-3xl dark:text-white">
          {topic.title}
        </h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-2">
            <Avatar name={topic.author.name} url={topic.author.avatarUrl} size="sm" />
            {t("community.postedBy", { name: topic.author.name })}
          </span>
          <time dateTime={topic.createdAt}>{relative(topic.createdAt)}</time>
          <span className="flex items-center gap-1.5 font-semibold text-brand-600 dark:text-slate-200">
            {glyph(ICONS.answers)}
            {t("community.answersCount", { count: Math.max(0, topic.posts - 1) })}
          </span>
          <StatusPills topic={topic} />
        </div>
        {mod && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => void apply(api.community.updateTopic(token, topic.id, { pinned: !topic.pinned }))}
            >
              {t(topic.pinned ? "community.unpin" : "community.pin")}
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => void apply(api.community.updateTopic(token, topic.id, { closed: !topic.closed }))}
            >
              {t(topic.closed ? "community.reopen" : "community.close")}
            </Button>
          </div>
        )}
      </header>
      <ErrorText error={error} />
      {data.truncated && <p className="text-sm text-slate-500">{t("community.truncated")}</p>}
      {first && (
        <div className="space-y-3">
          {card(first, 0)}
          {replyTo === first.id && (
            <div className="ml-4 sm:ml-8">
              <Composer
                token={token}
                area={area}
                topicId={topic.id}
                replyTo={first}
                onSent={(v) => {
                  setData(v);
                  setReplyTo(null);
                }}
                onCancel={() => setReplyTo(null)}
              />
            </div>
          )}
        </div>
      )}
      {roots.length > 0 && (
        <section className="space-y-3" aria-label={t("community.answers")}>
          <h3 className="text-sm font-semibold text-slate-500">
            {t("community.answersCount", { count: posts.length - 1 })}
          </h3>
          <ol className="space-y-4">{roots.map((n) => tree(n, 1))}</ol>
        </section>
      )}
      {canAnswer ? (
        <Card>
          <Composer token={token} area={area} topicId={topic.id} replyTo={null} onSent={setData} />
        </Card>
      ) : (
        <p className="text-sm text-slate-500">
          {t(
            area.mutedUntil
              ? "community.mutedShort"
              : area.archived
                ? "community.archivedHint"
                : "community.closedHint",
          )}
        </p>
      )}
    </article>
  );
}

"use client";

/** A post with its actions, and the previews of its links. */
import { Avatar } from "@/components/avatar";
import { MuteButton } from "@/components/community-mod/mute";
import { EMPTY_DOC, FileList, type RichDoc, RichEditor, type RichValue, RichView } from "@/components/community-rich";
import { askConfirm, askText } from "@/components/dialogs";
import { ContentLink } from "@/components/external-link";
import { Markdown } from "@/components/markdown";
import { ReportDialog } from "@/components/report-content";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type {
  CommunityArea,
  CommunityLinkPreview,
  CommunityPost,
  CommunityTopic,
  CommunityTranslation,
} from "@academy/contracts";
import { useContext, useEffect, useState } from "react";
import { glyph, ICONS, TranslateTo, useRun } from "./common";
import { hasText, textOf } from "./compose";

/** What a post's parts read and do. */
interface PostState {
  p: CommunityPost;
  area: CommunityArea;
  topicId: string;
  topicOwn: boolean;
  busy: boolean;
  token: string;
  depth: number;
  canAnswer: boolean;
  onReply: () => void;
  apply: (p: Promise<CommunityTopic>) => Promise<unknown>;
  editing: boolean;
  setEditing: (v: boolean) => void;
  edit: RichValue;
  setEdit: (v: RichValue) => void;
  setReporting: (v: boolean) => void;
  done: number | null;
  translateTo: string | null;
  translation: CommunityTranslation | null;
  showTranslation: boolean;
  translating: boolean;
  mod: boolean;
  toggleTranslation: () => void;
  shown: { body: string; doc: unknown };
  startEdit: () => void;
}

/** Who wrote the post, when, and its marks. */
function PostHead({ s }: { s: PostState }) {
  const { t, relative, dateTime } = useI18n();
  const { p, mod } = s;
  return (
    <>
      <div className="flex items-start gap-3">
        <Avatar name={p.author.name} url={p.author.avatarUrl} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="font-semibold">{p.author.name}</span>
            {p.author.organisation && <span className="text-slate-500">{p.author.organisation}</span>}
            {p.author.moderator && <Badge>{t("community.team")}</Badge>}
            {p.solution && <Badge>{t("community.solution")}</Badge>}
            {mod && p.reports > 0 && <Badge tone="amber">{t("community.reports", { count: p.reports })}</Badge>}
          </div>
          <p className="text-xs text-slate-500">
            <time dateTime={p.createdAt} title={dateTime(p.createdAt)}>
              {relative(p.createdAt)}
            </time>
            {p.edited ? ` · ${t("community.edited")}` : ""}
          </p>
        </div>
      </div>
    </>
  );
}

/** What the post replies to, and its text: deleted, being edited, or shown (translated where asked). */
function PostBody({ s }: { s: PostState }) {
  const { t } = useI18n();
  const {
    p,
    area,
    busy,
    token,
    depth,
    apply,
    editing,
    setEditing,
    edit,
    setEdit,
    translation,
    showTranslation,
    shown,
  } = s;
  return (
    <>
      {p.replyTo && depth === 0 && (
        <blockquote className="border-l-4 border-slate-200 pl-3 text-sm text-slate-500 dark:border-slate-700">
          {t("community.replyTo", { name: p.replyTo.author })}
          {p.replyTo.excerpt && <span className="block whitespace-pre-wrap break-words">{p.replyTo.excerpt}</span>}
        </blockquote>
      )}
      {p.deleted ? (
        <p className="text-sm italic text-slate-500">{t("community.deleted")}</p>
      ) : editing ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void apply(api.community.editPost(token, p.id, textOf(edit))).then(() => setEditing(false));
          }}
        >
          <RichEditor
            token={token}
            areaId={area.id}
            value={edit}
            onChange={setEdit}
            placeholder={t("community.body")}
            busy={busy}
          />
          <div className="flex gap-2">
            <Button disabled={busy || !hasText(edit)}>{t("community.save")}</Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              {t("community.cancel")}
            </Button>
          </div>
        </form>
      ) : (
        <>
          {p.hidden && <p className="text-xs text-amber-700 dark:text-amber-300">{t("community.hidden")}</p>}
          {p.format === "rich" ? (
            <RichView token={token} doc={shown.doc} />
          ) : (
            shown.body && (
              <Markdown images={false} className="break-words text-sm">
                {shown.body}
              </Markdown>
            )
          )}
          {showTranslation && translation && (
            <p className="text-xs text-slate-500">{t("community.translatedNote", { lang: translation.lang })}</p>
          )}
          <LinkPreviews token={token} postId={p.id} body={p.body} />
          <FileList token={token} files={p.files} />
        </>
      )}
    </>
  );
}

/** Like, answer, translate, and the author's edit and delete. */
function PostReactions({ s }: { s: PostState }) {
  const { t } = useI18n();
  const {
    p,
    busy,
    token,
    canAnswer,
    onReply,
    apply,
    translateTo,
    showTranslation,
    translating,
    mod,
    toggleTranslation,
    startEdit,
  } = s;
  return (
    <>
      <Button
        variant="ghost"
        disabled={busy || p.mine}
        aria-pressed={p.liked}
        onClick={() => void apply(api.community.like(token, p.id))}
      >
        <span className="inline-flex items-center gap-1.5">
          {glyph(ICONS.like)}
          {t("community.like")}
          {p.likes ? ` · ${p.likes}` : ""}
        </span>
      </Button>
      {canAnswer && (
        <Button variant="ghost" disabled={busy} onClick={onReply}>
          <span className="inline-flex items-center gap-1.5">
            {glyph(ICONS.answers)}
            {t("community.answerThis")}
          </span>
        </Button>
      )}
      {translateTo && !p.mine && p.body.trim() && (
        <Button variant="ghost" disabled={translating} aria-pressed={showTranslation} onClick={toggleTranslation}>
          {t(
            translating ? "community.translating" : showTranslation ? "community.showOriginal" : "community.translate",
          )}
        </Button>
      )}
      {p.mine && (
        <Button variant="ghost" disabled={busy} onClick={startEdit}>
          {t("community.edit")}
        </Button>
      )}
      {(p.mine || mod) && (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            // A moderator removing someone else's post says why: its author is told (ADR 0332).
            if (!p.mine && p.author.id) {
              const why = await askText(t("notices.moderation.removeReason"), "", {
                confirm: t("community.delete"),
              });
              if (why !== null) void apply(api.community.deletePost(token, p.id, why.trim()));
            } else if (await askConfirm(t("community.deleteConfirm")))
              void apply(api.community.deletePost(token, p.id));
          }}
        >
          {t("community.delete")}
        </Button>
      )}
    </>
  );
}

/** Mark the solution, report, and a moderator's mute. */
function PostModeration({ s }: { s: PostState }) {
  const { t } = useI18n();
  const { p, area, topicId, topicOwn, busy, token, depth, apply, setReporting, done, mod } = s;
  return (
    <>
      {area.questions && (topicOwn || mod) && !p.hidden && depth > 0 && (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() =>
            void apply(api.community.updateTopic(token, topicId, { solutionId: p.solution ? null : p.id }))
          }
        >
          {t(p.solution ? "community.unmarkSolution" : "community.markSolution")}
        </Button>
      )}
      {!p.mine && done === null && (
        <Button variant="ghost" disabled={busy} onClick={() => setReporting(true)}>
          <span className="inline-flex items-center gap-1.5">
            {glyph(ICONS.flag)}
            {t(depth === 0 ? "community.reportTopic" : "community.report")}
          </span>
        </Button>
      )}
      {done !== null && (
        <span role="status" className="text-xs text-slate-500">
          {done ? t("notices.sentShort", { ref: done }) : t("community.reported")}
        </span>
      )}
      {mod && !p.mine && p.author.id && !p.author.moderator && (
        <MuteButton token={token} areaId={area.id} accountId={p.author.id} name={p.author.name} disabled={busy} />
      )}
    </>
  );
}

/** What can be done with a post: like, answer, translate, edit, delete, mark the solution, report, mute. */
function PostActions({ s }: { s: PostState }) {
  const { p, editing } = s;
  return (
    <>
      {!p.deleted && !editing && (
        <div className="flex flex-wrap items-center gap-1">
          <PostReactions s={s} />
          <PostModeration s={s} />
        </div>
      )}
    </>
  );
}

export function PostCard({
  post: p,
  area,
  topicId,
  topicOwn,
  busy,
  token,
  depth,
  canAnswer,
  onReply,
  apply,
}: {
  post: CommunityPost;
  area: CommunityArea;
  topicId: string;
  topicOwn: boolean;
  busy: boolean;
  token: string;
  depth: number;
  canAnswer: boolean;
  onReply: () => void;
  apply: (p: Promise<CommunityTopic>) => Promise<unknown>;
}) {
  const { run, error } = useRun();
  const [editing, setEditing] = useState(false),
    [edit, setEdit] = useState<RichValue>({ doc: EMPTY_DOC, files: [] }),
    [reporting, setReporting] = useState(false),
    [done, setDone] = useState<number | null>(null);
  const translateTo = useContext(TranslateTo),
    [translation, setTranslation] = useState<CommunityTranslation | null>(null),
    [showTranslation, setShowTranslation] = useState(false),
    [translating, setTranslating] = useState(false);
  const mod = area.canModerate;
  // A translation belongs to the text it was made from: an edit drops it (the server drops its copy too).
  useEffect(() => {
    setTranslation(null);
    setShowTranslation(false);
  }, [p.body]);
  const toggleTranslation = () => {
    if (showTranslation) return setShowTranslation(false);
    if (translation) return setShowTranslation(true);
    setTranslating(true);
    void run(async () => {
      setTranslation(await api.community.translate(token, p.id));
      setShowTranslation(true);
    }).finally(() => setTranslating(false));
  };
  const shown =
    showTranslation && translation
      ? { body: translation.body, doc: translation.doc ?? p.doc }
      : { body: p.body, doc: p.doc };
  const startEdit = () => {
    // Older Markdown posts become plain paragraphs when edited.
    const doc =
      p.format === "rich" && p.doc
        ? (p.doc as RichDoc)
        : {
            type: "doc",
            content: p.body
              .split(/\n{2,}/)
              .map((para) => ({ type: "paragraph", content: para ? [{ type: "text", text: para }] : [] })),
          };
    setEdit({ doc, files: p.files });
    setEditing(true);
  };
  const s: PostState = {
    p,
    area,
    topicId,
    topicOwn,
    busy,
    token,
    depth,
    canAnswer,
    onReply,
    apply,
    editing,
    setEditing,
    edit,
    setEdit,
    setReporting,
    done,
    translateTo,
    translation,
    showTranslation,
    translating,
    mod,
    toggleTranslation,
    shown,
    startEdit,
  };
  return (
    <Card
      className={`space-y-3 ${p.solution ? "border-emerald-400 dark:border-emerald-700" : ""} ${depth === 0 ? "" : "bg-slate-50/60 dark:bg-slate-900/40"}`}
    >
      <PostHead s={s} />
      <PostBody s={s} />
      <ErrorText error={error} />
      <PostActions s={s} />
      {reporting && (
        <ReportDialog
          kind="community_post"
          id={p.id}
          label={depth === 0 ? undefined : p.author.name}
          onClose={(ref) => {
            setReporting(false);
            if (ref !== null) setDone(ref);
          }}
        />
      )}
    </Card>
  );
}

/** Title and description of the links in a post, fetched by the server (no pictures, so no outside site learns who reads). */
function LinkPreviews({ token, postId, body }: { token: string; postId: string; body: string }) {
  const [list, setList] = useState<CommunityLinkPreview[]>([]);
  const hasLink = /https?:\/\//.test(body);
  useEffect(() => {
    if (!hasLink) return setList([]);
    let live = true;
    void api.community.previews(token, postId).then(
      (r) => {
        if (live) setList(r.previews);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [token, postId, body, hasLink]);
  if (!list.length) return null;
  return (
    <ul className="space-y-2">
      {list.map((l) => (
        <li key={l.url}>
          <ContentLink
            href={l.url}
            nofollow
            className="block rounded-xl border border-slate-200 p-3 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <span className="block text-xs text-slate-500">{l.site}</span>
            <span className="block break-words text-sm font-medium text-brand-600">{l.title}</span>
            {l.description && (
              <span className="mt-1 block break-words text-xs text-slate-600 dark:text-slate-400">{l.description}</span>
            )}
          </ContentLink>
        </li>
      ))}
    </ul>
  );
}

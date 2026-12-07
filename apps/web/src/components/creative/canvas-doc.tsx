"use client";

/**
 * A document with a canvas (ADR 0088), after the idea of CanvyDocs: text blocks written together,
 * with the room's boards, diagrams, pictures and documents embedded. An embedded board opens
 * beside the text to draw on. Embeds are references: who may see the document does not by that
 * see the embedded work; each embed shows only what its reader may open.
 * The embeds and the saved view stay together here: version-content.tsx draws the saved view, and an embed draws
 * version-content.tsx's view, so the two files import each other in one circle.
 */
import { useEffect, useRef, useState } from "react";
import { Node, mergeAttributes } from "@tiptap/core";
import Collaboration from "@tiptap/extension-collaboration";
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type NodeViewProps } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { CreativeArtifactDetail } from "@academy/contracts";
import { Badge, Button, Field, Input } from "@/components/ui";
import { CreativeVersionBody } from "./version-body";
import { CreativeTextProvider, type CreativeTextState } from "@/lib/creative-text";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { onContentLinkClick } from "@/components/external-link";
import { LINK_ATTRS } from "@/lib/external-links";
import { Beside } from "./canvas-doc/beside";
import type { EmbedKind } from "./canvas-doc/shared";
import { Toolbar } from "./canvas-doc/toolbar";

/** Links in the text: a new tab, no opener, no referrer (ADR 0336); a click on one goes through the notice. */
const LINK_HTML = {
  target: LINK_ATTRS.target,
  rel: `${LINK_ATTRS.rel} nofollow`,
  referrerpolicy: LINK_ATTRS.referrerPolicy,
};

/** Where an embed finds its room: kept per editor, since the editor builds the embed's view itself. */
interface Room {
  token: string;
  spaceId: string;
  open: (id: string) => void;
}
const roomOf = new WeakMap<object, Room>();

/** The look of the document's text (headings, lists, quotes, code, links), live and saved alike. */
export const VIEW =
  "space-y-3 break-words leading-relaxed [&_a]:text-brand-600 [&_a]:underline [&_blockquote]:border-l-4 [&_blockquote]:border-slate-200 [&_blockquote]:pl-3 [&_blockquote]:text-slate-600 dark:[&_blockquote]:border-slate-700 [&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 dark:[&_code]:bg-slate-800 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:text-lg [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-6 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-slate-950 [&_pre]:p-3 [&_pre]:text-slate-100 [&_ul]:list-disc [&_ul]:pl-6";

function EmbedView({ node, editor, selected, deleteNode }: NodeViewProps) {
  const room = roomOf.get(editor);
  return (
    <NodeViewWrapper
      className={`my-3 rounded-2xl border bg-white p-3 dark:bg-slate-950 ${selected ? "border-brand-500" : "border-slate-200 dark:border-slate-700"}`}
      data-drag-handle
    >
      <EmbedBody
        room={room ?? null}
        artifactId={String(node.attrs.artifactId)}
        kind={node.attrs.kind as EmbedKind}
        editable={editor.isEditable}
        remove={deleteNode}
      />
    </NodeViewWrapper>
  );
}
/** The editor node of one embedded piece of work: it keeps only the work's id and kind. */
export const CreativeEmbed = Node.create({
  name: "creativeEmbed",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes: () => ({ artifactId: { default: null }, kind: { default: "whiteboard" } }),
  parseHTML: () => [{ tag: "creative-embed" }],
  renderHTML: ({ HTMLAttributes }) => ["creative-embed", mergeAttributes(HTMLAttributes)],
  addNodeView: () => ReactNodeViewRenderer(EmbedView),
});

/** One embedded piece of work: its title and a look at it, or a note that it cannot be opened. */
function EmbedBody({
  room,
  artifactId,
  kind,
  editable,
  remove,
}: {
  room: Room | null;
  artifactId: string;
  kind: EmbedKind;
  editable: boolean;
  remove?: () => void;
}) {
  const { t } = useI18n();
  const [data, setData] = useState<CreativeArtifactDetail | null>(null),
    [missing, setMissing] = useState(false),
    [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (room)
      void api
        .creative(room.token)
        .artifact(room.spaceId, artifactId)
        .then(
          (d) => {
            if (live) setData(d);
          },
          () => {
            if (live) setMissing(true);
          },
        );
    return () => {
      live = false;
    };
  }, [room, artifactId]);
  useEffect(() => {
    let live = true,
      url: string | null = null;
    const image = data?.assets.find((f) => ["image/png", "image/jpeg", "image/webp"].includes(f.mime));
    if (room && data && kind === "file" && image)
      void api
        .creative(room.token)
        .downloadAsset(room.spaceId, artifactId, image.id)
        .then(
          (b) => {
            url = URL.createObjectURL(b);
            if (live) setPicture(url);
          },
          () => {},
        );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [room, data, kind, artifactId]);
  return (
    <div className="space-y-2" contentEditable={false}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{t(`creative.artifacts.kinds.${kind}`)}</Badge>
        <span className="min-w-0 break-words font-medium">
          {data?.artifact.title ?? (missing || !room ? t("creative.canvas.embedHidden") : t("common.loading"))}
        </span>
        <span className="grow" />
        {room && data && (kind === "whiteboard" || kind === "mermaid" || kind === "document") && (
          <Button type="button" variant="secondary" onClick={() => room.open(artifactId)}>
            {t("creative.canvas.openBeside")}
          </Button>
        )}
        {editable && remove && (
          <Button type="button" variant="ghost" onClick={remove}>
            {t("creative.canvas.removeEmbed")}
          </Button>
        )}
      </div>
      {data &&
        kind === "file" &&
        (picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local object address of a protected file
          <img src={picture} alt={data.artifact.title} className="max-h-96 max-w-full rounded-xl" />
        ) : (
          <ul className="text-sm text-slate-500">
            {data.assets.map((f) => (
              <li key={f.id}>{f.filename}</li>
            ))}
          </ul>
        ))}
      {data && kind !== "file" && (
        <div className="max-h-96 overflow-hidden rounded-xl border border-slate-100 dark:border-slate-800">
          <CreativeVersionBody
            Document={StaticDoc}
            kind={data.artifact.kind}
            content={data.content}
            title={data.artifact.title}
          />
        </div>
      )}
    </div>
  );
}

/** Whether the text can be written: ready, editable, and neither blocked nor invalid. */
const isWritable = (state: CreativeTextState | null) =>
  !!state?.ready && state.editable && !["blocked", "invalid"].includes(state.status);

/** The save state in a word: connecting, saving, saved, or the connection's own status. */
const statusOf = (state: CreativeTextState | null) =>
  !state ? "connecting" : state.status === "live" ? (state.pending ? "saving" : "saved") : state.status;

/** The canvas document: its title, its save state, the shared text, and a piece of work opened beside it. */
export function CreativeCanvasDoc({
  token,
  data,
  busy,
  onDirty,
  onPending,
  onMeta,
  onSaveTitle,
}: {
  token: string;
  data: CreativeArtifactDetail;
  busy: boolean;
  onDirty: (dirty: boolean) => void;
  onPending: (pending: boolean) => void;
  onMeta: (revision: number, editable: boolean, title: string) => void;
  onSaveTitle: (title: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const a = data.artifact,
    spaceId = a.spaceId;
  const [provider, setProvider] = useState<CreativeTextProvider | null>(null),
    [state, setState] = useState<CreativeTextState | null>(null);
  const [name, setName] = useState(a.title),
    [side, setSide] = useState<string | null>(null);
  const latest = useRef({ token, onMeta, onPending });
  latest.current = { token, onMeta, onPending };
  useEffect(() => {
    const p = new CreativeTextProvider(latest.current.token, spaceId, a.id, (s) => {
      setState(s);
      latest.current.onPending(s.pending);
      if (s.ready) latest.current.onMeta(s.revision, s.editable, s.title);
    });
    setProvider(p);
    return () => {
      p.destroy();
    };
  }, [spaceId, a.id]);
  useEffect(() => {
    provider?.setToken(token);
  }, [provider, token]);
  useEffect(() => onDirty(name !== a.title), [name, a.title, onDirty]);
  const writable = isWritable(state);
  const live = !!provider && !!state?.ready && state.fallback === null;
  return (
    <div className="space-y-3">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void onSaveTitle(name);
        }}
      >
        <Field label={t("creative.artifacts.name")}>
          <Input
            required
            maxLength={200}
            value={name}
            disabled={!writable || busy}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {writable && (
          <Button disabled={busy || !name.trim() || name === a.title}>{t("creative.text.saveTitle")}</Button>
        )}
      </form>
      <div role="status" aria-live="polite" className="text-sm text-slate-500">
        {t(`creative.text.${statusOf(state)}`)}
      </div>
      <p className="text-xs text-slate-500">{t("creative.canvas.hint")}</p>
      <div className={`grid items-start gap-4 ${side ? "xl:grid-cols-2" : ""}`}>
        <div className="min-w-0">
          {live && provider ? (
            <LiveDoc
              key={a.id}
              token={token}
              spaceId={spaceId}
              projectId={a.projectId}
              title={name}
              provider={provider}
              writable={writable}
              busy={busy}
              open={setSide}
            />
          ) : (
            <StaticDoc token={token} spaceId={spaceId} doc={data.content.doc} open={setSide} />
          )}
        </div>
        {side && <Beside key={side} token={token} spaceId={spaceId} artifactId={side} close={() => setSide(null)} />}
      </div>
      {!!state?.members.length && (
        <p className="break-words text-xs text-slate-500">
          {t("creative.text.present")}: {state.members.map((m) => m.name).join(", ")}
        </p>
      )}
      {state?.pending && provider && (
        <Button
          variant="secondary"
          onClick={() =>
            saveBlob(
              new Blob([JSON.stringify(provider.doc.getXmlFragment("doc").toJSON())], { type: "application/json" }),
              "creative-" + a.id + ".json",
            )
          }
        >
          {t("creative.text.download")}
        </Button>
      )}
    </div>
  );
}

function LiveDoc({
  token,
  spaceId,
  projectId,
  title,
  provider,
  writable,
  busy,
  open,
}: {
  token: string;
  spaceId: string;
  projectId: string | null;
  title: string;
  provider: CreativeTextProvider;
  writable: boolean;
  busy: boolean;
  open: (id: string) => void;
}) {
  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          undoRedo: false,
          heading: { levels: [1, 2, 3] },
          link: { openOnClick: false, autolink: true, protocols: ["mailto"], HTMLAttributes: LINK_HTML },
        }),
        Collaboration.configure({ document: provider.doc, field: "doc" }),
        CreativeEmbed,
      ],
      editable: writable,
      immediatelyRender: false,
      editorProps: { attributes: { class: "min-h-80 px-4 py-3 focus:outline-none" } },
    },
    [provider],
  );
  useEffect(() => {
    editor?.setEditable(writable);
  }, [editor, writable]);
  if (editor) roomOf.set(editor, { token, spaceId, open });
  return (
    <div className="rounded-xl border border-slate-300 bg-white focus-within:border-brand-500 dark:border-slate-700 dark:bg-slate-950">
      {editor && writable && (
        <Toolbar editor={editor} busy={busy} token={token} spaceId={spaceId} projectId={projectId} title={title} />
      )}
      <EditorContent editor={editor} className={VIEW} />
    </div>
  );
}

/** The saved document, for readers without editing rights and for versions: drawn from the checked JSON. */
export function StaticDoc({
  token,
  spaceId,
  doc,
  open,
}: {
  token: string | null;
  spaceId: string;
  doc: unknown;
  open?: (id: string) => void;
}) {
  const { t } = useI18n();
  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
          link: { openOnClick: false, HTMLAttributes: LINK_HTML },
        }),
        CreativeEmbed,
      ],
      content: (doc as object) ?? { type: "doc", content: [] },
      editable: false,
      immediatelyRender: false,
      editorProps: { attributes: { class: "px-4 py-3" } },
    },
    [doc],
  );
  if (editor && token) roomOf.set(editor, { token, spaceId, open: open ?? (() => {}) });
  return (
    <div onClick={onContentLinkClick(t)} className="rounded-xl border border-slate-200 dark:border-slate-700">
      <EditorContent editor={editor} className={VIEW} />
    </div>
  );
}

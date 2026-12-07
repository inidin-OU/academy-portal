"use client";

// Rich posts in the exchange: the editor with pictures and files, the read-only view, and the attachments.
import { AiFileBadge, AiUploadCheck } from "@/components/ai-upload";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Node, mergeAttributes } from "@tiptap/core";
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  useEditorState,
  type Editor,
  type NodeViewProps,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { CommunityFile } from "@academy/contracts";
import { COMMUNITY_FILE_MAX } from "@academy/contracts";
import { Button, ErrorText } from "@/components/ui";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askText } from "@/components/dialogs";
import { textNode } from "./community-rich/text-node";

/** A post's text as the editor keeps it: the document and the files sent with it. */
export interface RichValue {
  doc: RichDoc;
  files: CommunityFile[];
}
/** A rich text node (a document, block or text with marks), as the editor stores it. */
export interface RichDoc {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichDoc[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}
/** An empty post: one empty paragraph. */
export const EMPTY_DOC: RichDoc = { type: "doc", content: [{ type: "paragraph" }] };

/** Pictures come from the Academy with the person's token: loaded once per page as a local object address. */
const blobs = new Map<string, Promise<string>>();
function useFileUrl(token: string, id: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let p = blobs.get(id);
    if (!p) {
      p = api.community.file(token, id).then((b) => URL.createObjectURL(b));
      blobs.set(id, p);
      p.catch(() => blobs.delete(id));
    }
    void p.then(
      (u) => live && setUrl(u),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [token, id]);
  return url;
}

/** A picture of a post, loaded with the person's token. */
export function ProtectedImage({ token, id, alt }: { token: string; id: string; alt: string }) {
  const url = useFileUrl(token, id);
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element -- a local object address of a protected file
    <img src={url} alt={alt} className="my-2 max-h-[32rem] max-w-full rounded-xl" />
  ) : (
    <span className="my-2 block h-24 w-40 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
  );
}

/** The editor's picture: only a reference to an uploaded file, never an outside address. */
const tokenOf = new WeakMap<object, string>();
function ImageView({ node, editor, selected }: NodeViewProps) {
  const token = tokenOf.get(editor) ?? "";
  return (
    <NodeViewWrapper as="span" className={`inline-block ${selected ? "ring-2 ring-brand-500 rounded-xl" : ""}`}>
      <ProtectedImage token={token} id={String(node.attrs.fileId)} alt={String(node.attrs.alt ?? "")} />
    </NodeViewWrapper>
  );
}
const CommunityImage = Node.create({
  name: "communityImage",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes: () => ({ fileId: { default: null }, alt: { default: "" } }),
  parseHTML: () => [{ tag: "community-image" }],
  renderHTML: ({ HTMLAttributes }) => ["community-image", mergeAttributes(HTMLAttributes)],
  addNodeView: () => ReactNodeViewRenderer(ImageView),
});

const EMOJIS = [
  "😀",
  "😃",
  "😄",
  "😁",
  "😊",
  "🙂",
  "😉",
  "😍",
  "🤩",
  "😎",
  "🤔",
  "😅",
  "😂",
  "🙃",
  "😇",
  "😮",
  "😢",
  "😡",
  "🙏",
  "👍",
  "👎",
  "👏",
  "🙌",
  "💪",
  "👋",
  "🤝",
  "✌️",
  "👀",
  "❤️",
  "💡",
  "🎉",
  "🎨",
  "✏️",
  "📌",
  "📎",
  "📚",
  "✅",
  "❌",
  "⚠️",
  "❓",
  "⭐",
  "🔥",
  "🚀",
  "☕",
  "🌱",
  "🎯",
  "🏆",
  "💬",
];

const RICH_VIEW =
  "space-y-3 break-words text-sm leading-relaxed [&_a]:text-brand-600 [&_a]:underline [&_blockquote]:border-l-4 [&_blockquote]:border-slate-200 [&_blockquote]:pl-3 [&_blockquote]:text-slate-600 dark:[&_blockquote]:border-slate-700 dark:[&_blockquote]:text-slate-400 [&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 dark:[&_code]:bg-slate-800 [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:font-semibold [&_ol]:list-decimal [&_ol]:pl-6 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-slate-950 [&_pre]:p-3 [&_pre]:text-slate-100 [&_pre_code]:bg-transparent [&_ul]:list-disc [&_ul]:pl-6";

/** The editor of a rich post, with pictures and files. */
export function RichEditor({
  token,
  areaId,
  value,
  onChange,
  placeholder,
  busy,
}: {
  token: string;
  areaId: string;
  value: RichValue;
  onChange: (v: RichValue) => void;
  placeholder: string;
  busy?: boolean;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null),
    [uploading, setUploading] = useState(0),
    [emoji, setEmoji] = useState(false),
    [ai, setAi] = useState(false);
  const latest = useRef(value);
  latest.current = value;
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        link: { openOnClick: false, autolink: true, protocols: ["mailto"] },
      }),
      CommunityImage,
    ],
    content: value.doc,
    immediatelyRender: false,
    editorProps: { attributes: { "aria-label": placeholder, class: "min-h-32 px-3 py-2 focus:outline-none" } },
    onUpdate: ({ editor: e }) => onChange({ ...latest.current, doc: e.getJSON() as RichDoc }),
  });
  if (editor) tokenOf.set(editor, token);
  const upload = async (list: FileList | null, picture: boolean) => {
    if (!list || !editor) return;
    setError(null);
    for (const f of Array.from(list)) {
      if (f.size > COMMUNITY_FILE_MAX) {
        setError(t("community.rich.tooLarge"));
        continue;
      }
      if (latest.current.files.length >= 10) {
        setError(t("community.rich.tooMany"));
        break;
      }
      setUploading((n) => n + 1);
      try {
        const { file } = await api.community.upload(token, areaId, f, ai);
        const next = { ...latest.current, files: [...latest.current.files, file] };
        latest.current = next;
        onChange(next);
        if (picture && file.image)
          editor
            .chain()
            .focus()
            .insertContent({ type: "communityImage", attrs: { fileId: file.id, alt: file.filename } })
            .run();
      } catch (e) {
        setError(errorText(e));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };
  const removeFile = (id: string) => {
    if (!editor) return;
    // Its pictures leave the text too.
    const doc = editor.getJSON() as RichDoc;
    const strip = (n: RichDoc): RichDoc => ({
      ...n,
      ...(n.content
        ? { content: n.content.filter((c) => !(c.type === "communityImage" && c.attrs?.fileId === id)).map(strip) }
        : {}),
    });
    editor.commands.setContent(strip(doc));
    onChange({ doc: editor.getJSON() as RichDoc, files: latest.current.files.filter((f) => f.id !== id) });
  };
  return (
    <div className="rounded-xl border border-slate-300 bg-white focus-within:border-brand-500 dark:border-slate-700 dark:bg-slate-950">
      {editor && (
        <Toolbar
          editor={editor}
          busy={busy || uploading > 0}
          onPicture={(l) => void upload(l, true)}
          onFile={(l) => void upload(l, false)}
          onEmoji={() => setEmoji((v) => !v)}
        />
      )}
      {emoji && editor && (
        <div
          role="listbox"
          aria-label={t("community.rich.emoji")}
          className="grid grid-cols-8 gap-1 border-b border-slate-200 p-2 sm:grid-cols-12 dark:border-slate-800"
        >
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              role="option"
              aria-selected={false}
              className="rounded-lg p-1 text-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              onClick={() => {
                editor.chain().focus().insertContent(e).run();
                setEmoji(false);
              }}
            >
              {e}
            </button>
          ))}
        </div>
      )}
      <EditorContent editor={editor} className={RICH_VIEW} />
      <AiUploadCheck checked={ai} onChange={setAi} disabled={busy || uploading > 0} className="px-3 pb-2" />
      {uploading > 0 && (
        <p role="status" className="px-3 pb-2 text-xs text-slate-500">
          {t("community.rich.uploading")}
        </p>
      )}
      <ErrorText error={error} />
      {value.files.length > 0 && (
        <ul className="space-y-1 border-t border-slate-200 px-3 py-2 dark:border-slate-800">
          {value.files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="min-w-0 break-all">
                {f.image ? "🖼️" : "📎"} {f.filename}{" "}
                <span className="text-xs text-slate-500">({Math.ceil(f.bytes / 1024)} KB)</span>{" "}
                <AiFileBadge ai={f.aiGenerated} />
              </span>
              <Button type="button" variant="ghost" onClick={() => removeFile(f.id)}>
                {t("community.rich.removeFile")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Toolbar({
  editor,
  busy,
  onPicture,
  onFile,
  onEmoji,
}: {
  editor: Editor;
  busy: boolean;
  onPicture: (l: FileList | null) => void;
  onFile: (l: FileList | null) => void;
  onEmoji: () => void;
}) {
  const { t } = useI18n();
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      block: e.isActive("codeBlock"),
      link: e.isActive("link"),
    }),
  });
  const picture = useRef<HTMLInputElement>(null),
    file = useRef<HTMLInputElement>(null);
  const b = (label: string, on: boolean, run: () => void, text: ReactNode) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      disabled={busy}
      className={`min-w-8 rounded-lg px-2 py-1 text-sm ${on ? "bg-brand-100 text-brand-700 dark:bg-slate-700" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      {text}
    </button>
  );
  const link = async () => {
    if (s.link) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    const href = await askText(t("community.rich.linkPrompt"), "https://");
    if (href && /^(https?:\/\/|mailto:)/i.test(href))
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
  };
  return (
    <div
      role="toolbar"
      aria-label={t("community.rich.toolbar")}
      className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 p-1 dark:border-slate-800"
    >
      {b(t("community.rich.bold"), s.bold, () => editor.chain().focus().toggleBold().run(), <strong>B</strong>)}
      {b(t("community.rich.italic"), s.italic, () => editor.chain().focus().toggleItalic().run(), <em>I</em>)}
      {b(t("community.rich.underline"), s.underline, () => editor.chain().focus().toggleUnderline().run(), <u>U</u>)}
      {b(t("community.rich.strike"), s.strike, () => editor.chain().focus().toggleStrike().run(), <s>S</s>)}
      {b(t("community.rich.heading"), s.h2, () => editor.chain().focus().toggleHeading({ level: 2 }).run(), "H2")}
      {b(t("community.rich.subheading"), s.h3, () => editor.chain().focus().toggleHeading({ level: 3 }).run(), "H3")}
      {b(t("community.rich.bullets"), s.bullet, () => editor.chain().focus().toggleBulletList().run(), "•")}
      {b(t("community.rich.numbers"), s.ordered, () => editor.chain().focus().toggleOrderedList().run(), "1.")}
      {b(t("community.rich.quote"), s.quote, () => editor.chain().focus().toggleBlockquote().run(), "❝")}
      {b(t("community.rich.code"), s.code, () => editor.chain().focus().toggleCode().run(), <code>{"</>"}</code>)}
      {b(t("community.rich.codeBlock"), s.block, () => editor.chain().focus().toggleCodeBlock().run(), "{ }")}
      {b(t("community.rich.link"), s.link, link, "🔗")}
      <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />
      {b(t("community.rich.picture"), false, () => picture.current?.click(), "🖼️")}
      {b(t("community.rich.attach"), false, () => file.current?.click(), "📎")}
      {b(t("community.rich.emoji"), false, onEmoji, "😊")}
      <input
        ref={picture}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        hidden
        onChange={(e) => {
          onPicture(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={file}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          onFile(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/** A rich post, drawn from its checked document: no HTML from anyone is ever inserted. */
export function RichView({ token, doc }: { token: string; doc: unknown }) {
  const root = doc as RichDoc | null;
  if (!root?.content) return null;
  return (
    <div className={RICH_VIEW}>
      {root.content.map((n, i) => (
        <RichNodeView key={i} token={token} node={n} />
      ))}
    </div>
  );
}

function RichNodeView({ token, node }: { token: string; node: RichDoc }): ReactNode {
  const kids = node.content?.map((c, i) => <RichNodeView key={i} token={token} node={c} />);
  switch (node.type) {
    case "paragraph":
      return <p>{kids}</p>;
    case "heading":
      return node.attrs?.level === 3 ? <h4>{kids}</h4> : <h3>{kids}</h3>;
    case "bulletList":
      return <ul>{kids}</ul>;
    case "orderedList":
      return <ol start={typeof node.attrs?.start === "number" ? node.attrs.start : undefined}>{kids}</ol>;
    case "listItem":
      return <li>{kids}</li>;
    case "blockquote":
      return <blockquote>{kids}</blockquote>;
    case "codeBlock":
      return (
        <pre>
          <code>{kids}</code>
        </pre>
      );
    case "horizontalRule":
      return <hr className="my-3 border-slate-200 dark:border-slate-700" />;
    case "hardBreak":
      return <br />;
    case "communityImage":
      return typeof node.attrs?.fileId === "string" ? (
        <ProtectedImage token={token} id={node.attrs.fileId} alt={String(node.attrs.alt ?? "")} />
      ) : null;
    case "text":
      return textNode(node);
    default:
      return null;
  }
}

/** Attachments below a post: each a download through the Academy. */
export function FileList({ token, files }: { token: string; files: CommunityFile[] }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const others = files.filter((f) => !f.image);
  // Pictures stand in the text; those a model made are named here, so the post says it.
  const aiPictures = files.filter((f) => f.image && f.aiGenerated);
  if (!others.length && !aiPictures.length) return null;
  return (
    <div className="space-y-1">
      {aiPictures.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500" data-testid="ai-pictures">
          <AiFileBadge ai />
          {aiPictures.map((f) => f.filename).join(", ")}
        </p>
      )}
      <ul className="flex flex-wrap gap-2">
        {others.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              className="rounded-lg border border-slate-200 px-2 py-1 text-sm hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-900"
              title={t("community.rich.download")}
              onClick={() =>
                void api.community.file(token, f.id).then(
                  (b) => saveBlob(b, f.filename),
                  (e) => setError(errorText(e)),
                )
              }
            >
              📎 {f.filename} <span className="text-xs text-slate-500">({Math.ceil(f.bytes / 1024)} KB)</span>{" "}
              <AiFileBadge ai={f.aiGenerated} />
            </button>
          </li>
        ))}
      </ul>
      <ErrorText error={error} />
    </div>
  );
}
